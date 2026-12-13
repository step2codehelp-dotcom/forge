"""The API under /api, and the web page from frontend/."""
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from starlette.exceptions import HTTPException as StarletteHTTPException

from .db import connect

app = FastAPI(title="My App")
db = connect()
STATIC = Path(__file__).resolve().parent.parent / "frontend"


# Every error is JSON shaped {"error": "message"}: the page shows that message to the person.
@app.exception_handler(StarletteHTTPException)
async def http_error(request: Request, exc: StarletteHTTPException):
    return JSONResponse({"error": str(exc.detail)}, status_code=exc.status_code)


@app.exception_handler(RequestValidationError)
async def bad_input(request: Request, exc: RequestValidationError):
    first = (exc.errors() or [{}])[0]
    field = ".".join(str(p) for p in first.get("loc", ())[1:]) or "The request"
    return JSONResponse({"error": f"{field}: {first.get('msg', 'is not valid')}."}, status_code=400)


class ItemIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)


class ItemPatch(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    done: bool | None = None


def to_item(row) -> dict:
    return {"id": row["id"], "title": row["title"], "done": bool(row["done"]), "createdAt": row["created_at"]}


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/items")
def list_items():
    return [to_item(r) for r in db.execute("SELECT * FROM items ORDER BY id DESC")]


@app.post("/api/items", status_code=201)
def add_item(body: ItemIn):
    cur = db.execute("INSERT INTO items (title) VALUES (?)", (body.title.strip(),))
    db.commit()
    return to_item(db.execute("SELECT * FROM items WHERE id = ?", (cur.lastrowid,)).fetchone())


@app.patch("/api/items/{item_id}")
def update_item(item_id: int, body: ItemPatch):
    row = db.execute("SELECT * FROM items WHERE id = ?", (item_id,)).fetchone()
    if row is None:
        raise HTTPException(404, "Item not found.")
    title = body.title.strip() if body.title is not None else row["title"]
    done = int(body.done) if body.done is not None else row["done"]
    db.execute("UPDATE items SET title = ?, done = ? WHERE id = ?", (title, done, item_id))
    db.commit()
    return to_item(db.execute("SELECT * FROM items WHERE id = ?", (item_id,)).fetchone())


@app.delete("/api/items/{item_id}", status_code=204)
def delete_item(item_id: int):
    cur = db.execute("DELETE FROM items WHERE id = ?", (item_id,))
    db.commit()
    if cur.rowcount == 0:
        raise HTTPException(404, "Item not found.")
    return Response(status_code=204)


# The web page. Mounted last so /api routes win.
app.mount("/", StaticFiles(directory=STATIC, html=True), name="frontend")
