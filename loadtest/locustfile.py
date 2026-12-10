"""Forge load test: people sign up, chat with the mock AI, build apps step by step and save projects.

Needs the backend running with MOCK_AI=1. Set FORGE_LOAD_MODE=platform to send the prompts through
LiteLLM to the Forge Cloud models instead (for a memory check against a fake provider; raise
PLATFORM_RPM and DAILY_QUOTA on that server first). Example (30 users for 10 minutes):
    locust -f locustfile.py --headless -u 30 -r 3 -t 10m --host http://127.0.0.1:8001 \
           --csv results/run --html results/report.html
"""
import json
import os
import random
import time
import uuid

from locust import HttpUser, between, events, task
from locust.exception import StopUser

LOAD_MODE = os.environ.get("FORGE_LOAD_MODE", "mock")   # "mock" or "platform"

PROMPTS_CODE = ["Build a to-do app", "Make a calculator", "Create a landing page for a bakery",
                "Build a pomodoro timer", "Make a quiz game", "Create a budget tracker"]
PROMPTS_AGENT = ["Make a pitch deck on solar energy", "Write a report on EV charging",
                 "Compare three CRM tools in a table", "Plan a product launch"]


class ForgeUser(HttpUser):
    # Think time between actions, like a person reading and typing.
    wait_time = between(3, 8)

    def on_start(self):
        self.email = f"load-{uuid.uuid4().hex[:12]}@example.com"
        self.password = "load-test-password-1"
        self.chats = []  # [{id, project_id, mode, seq, files}]
        self.signed_in_at = 0.0
        r = self.client.post("/api/auth/register", json={"email": self.email, "password": self.password},
                             name="/api/auth/register")
        if r.status_code != 201:
            raise StopUser()
        self._take_tokens(r.json())

    # ------------------------------------------------------------ helpers
    def _take_tokens(self, data):
        self.access = data["access_token"]
        self.refresh = data["refresh_token"]
        self.signed_in_at = time.time()

    @property
    def h(self):
        return {"Authorization": f"Bearer {self.access}"}

    def _new_chat(self, mode):
        cid = str(uuid.uuid4())
        title = random.choice(PROMPTS_CODE if mode == "code" else PROMPTS_AGENT)
        r = self.client.post("/api/chats", json={"id": cid, "title": title, "mode": mode}, headers=self.h,
                             name="/api/chats [create]")
        if r.status_code != 201:
            return None
        chat = {"id": cid, "project_id": r.json()["project_id"], "mode": mode, "seq": 0, "files": {}, "title": title}
        self.chats.append(chat)
        return chat

    def _save_message(self, chat, role, content, meta=None, mid=None):
        mid = mid or str(uuid.uuid4())
        self.client.post(f"/api/chats/{chat['id']}/messages", headers=self.h, name="/api/chats/[id]/messages [save]",
                         json={"id": mid, "seq": chat["seq"], "role": role, "content": content,
                               "model": "forge-test" if role == "ai" else None, "meta": meta or {}})
        chat["seq"] += 1
        return mid

    def _stream(self, chat, prompt, system=None, run_id=None, step=None):
        messages = ([{"role": "system", "content": system}] if system else []) + [{"role": "user", "content": prompt}]
        body = {"mode": LOAD_MODE, "model": "mock" if LOAD_MODE == "mock" else "auto", "purpose": chat["mode"],
                "messages": messages}
        if run_id:
            body.update(run_id=run_id, step=step)
        start = time.perf_counter()
        first = None
        text = []
        with self.client.post("/api/ai/stream", json=body, headers=self.h, stream=True, catch_response=True,
                              name="/api/ai/stream") as r:
            if r.status_code != 200:
                r.failure(f"status {r.status_code}")
                return ""
            done = False
            for raw in r.iter_lines():
                if not raw:
                    continue
                line = raw.decode() if isinstance(raw, bytes) else raw
                if not line.startswith("data: "):
                    continue
                ev = json.loads(line[6:])
                if ev["type"] == "delta":
                    if first is None:
                        first = time.perf_counter()
                        events.request.fire(request_type="SSE", name="first token",
                                            response_time=(first - start) * 1000, response_length=0,
                                            exception=None, context={})
                    text.append(ev["text"])
                elif ev["type"] == "done":
                    done = True
                elif ev["type"] == "error":
                    r.failure(f"stream error {ev.get('code')}")
                    return ""
            if not done:
                r.failure("stream ended without done")
                return ""
            r.success()
        return "".join(text)

    # ------------------------------------------------------------ tasks
    @task(3)
    def build_app(self):
        """Phase 3: the coding agent builds an approved plan. A run with 3 steps; each step streams an
        answer, updates the step's status and saves a checkpoint version, like the web app does."""
        chat = self._new_chat("code")
        if chat is None:
            return
        plan = ["Show the app name and how many items are left", "Add a stats endpoint to the API",
                "Update README.md with the app name"]
        run_id = str(uuid.uuid4())
        r = self.client.post("/api/runs", headers=self.h, name="/api/runs [create]",
                             json={"id": run_id, "chat_id": chat["id"], "project_id": chat["project_id"],
                                   "goal": chat["title"], "plan": plan})
        if r.status_code != 201:
            return
        # The starter template: about 18 files and 60 KB, saved once as the first checkpoint.
        template = {f"client/src/file{i}.jsx": f"// {chat['title']}\n" + "export const x = 1;\n" * 150 for i in range(18)}
        chat["files"].update(template)
        self.client.post(f"/api/projects/{chat['project_id']}/versions", headers=self.h, name="/api/projects/[id]/versions [checkpoint]",
                         json={"files": template, "run_id": run_id})
        for i, title in enumerate(plan):
            self.client.patch(f"/api/runs/{run_id}", headers=self.h, json={"status": "running", "current_step": i},
                              name="/api/runs/[id] [update]")
            self.client.patch(f"/api/runs/{run_id}/steps/{i}", headers=self.h, json={"status": "running"},
                              name="/api/runs/[id]/steps/[n] [update]")
            answer = self._stream(chat, f"Do step {i + 1} of 3: {title}\nGoal: {chat['title']}",
                                  system="You are Forge. You are doing ONE step of a plan.", run_id=run_id, step=i)
            if not answer:
                self.client.patch(f"/api/runs/{run_id}", headers=self.h, json={"status": "paused", "paused_reason": "error"},
                                  name="/api/runs/[id] [update]")
                return
            changed = {f"client/src/file{i}.jsx": f"// step {i + 1}\n{answer[:3000]}"}
            chat["files"].update(changed)
            self.client.patch(f"/api/runs/{run_id}/steps/{i}", headers=self.h, name="/api/runs/[id]/steps/[n] [update]",
                              json={"status": "done", "provider": "mock", "model": "mock", "files_changed": list(changed),
                                    "tokens_in": 2000, "tokens_out": len(answer) // 4})
            self.client.post(f"/api/projects/{chat['project_id']}/versions", headers=self.h, name="/api/projects/[id]/versions [checkpoint]",
                             json={"files": changed, "run_id": run_id})
            time.sleep(random.uniform(0.2, 1.0))   # applying the files, rendering, the next prompt
        self.client.patch(f"/api/runs/{run_id}", headers=self.h, json={"status": "done", "current_step": 3},
                          name="/api/runs/[id] [update]")

    @task(4)
    def build_step(self):
        """Send a prompt, stream the mock answer, save both messages and the changed files."""
        mode = random.choice(["code", "code", "agent"])
        chat = random.choice(self.chats) if self.chats and random.random() < 0.6 else self._new_chat(mode)
        if chat is None:
            return
        prompt = random.choice(PROMPTS_CODE if chat["mode"] == "code" else PROMPTS_AGENT)
        self._save_message(chat, "user", prompt)
        answer = self._stream(chat, prompt)
        if not answer:
            return
        self._save_message(chat, "ai", answer, meta={"steps": [{"label": "Writing the answer", "status": "done"}],
                                                     "time": "3s", "live": True})
        if chat["mode"] == "code":
            n = len(chat["files"])
            changed = {"index.html": f"<!DOCTYPE html><h1>{chat['title']}</h1><p>v{n}-{uuid.uuid4().hex}</p>" + answer[:2000]}
            if random.random() < 0.5:
                changed[f"src/part{random.randint(1, 8)}.js"] = f"export const v = '{uuid.uuid4().hex}';\n" * random.randint(5, 60)
        else:
            changed = {".forge/workspace.json": json.dumps({"doc": answer, "order": []})}
        chat["files"].update(changed)
        self.client.post(f"/api/projects/{chat['project_id']}/versions", headers=self.h, json={"files": changed},
                         name="/api/projects/[id]/versions [save]")

    @task(3)
    def open_app(self):
        """What the app does on load: list chats, then messages and files of one."""
        r = self.client.get("/api/chats", headers=self.h, name="/api/chats [list]")
        if r.status_code != 200 or not r.json():
            return
        c = random.choice(r.json())
        self.client.get(f"/api/chats/{c['id']}/messages", headers=self.h, name="/api/chats/[id]/messages [list]")
        if c.get("project_id"):
            self.client.get(f"/api/projects/{c['project_id']}/files", headers=self.h, name="/api/projects/[id]/files")

    @task(1)
    def history(self):
        """Look at version history and sometimes restore an older version."""
        if not self.chats:
            return
        chat = random.choice(self.chats)
        r = self.client.get(f"/api/projects/{chat['project_id']}/versions", headers=self.h,
                            name="/api/projects/[id]/versions [list]")
        if r.status_code == 200 and len(r.json()) > 1 and random.random() < 0.3:
            old = r.json()[-1]["version_no"]
            self.client.post(f"/api/projects/{chat['project_id']}/restore/{old}", headers=self.h,
                             name="/api/projects/[id]/restore")

    @task(1)
    def keep_session(self):
        """Refresh the session the way the app does when the 15-minute access token runs out."""
        if time.time() - self.signed_in_at < 120:
            self.client.get("/api/me", headers=self.h, name="/api/me")
            return
        r = self.client.post("/api/auth/refresh", json={"refresh_token": self.refresh}, name="/api/auth/refresh")
        if r.status_code == 200:
            self._take_tokens(r.json())
