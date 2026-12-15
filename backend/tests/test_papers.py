"""Paper mode: reference search (Semantic Scholar, then OpenAlex), test papers and the paper purpose."""
import json
import time

import httpx
import pytest


@pytest.fixture(autouse=True)
def fresh_cache():
    from app.routers import papers
    papers._cache.clear()
    papers.per_user._hits.clear()
    papers.pdf_per_user._hits.clear()
    yield
    papers._cache.clear()


def test_papers_listed_in_models(client, user):
    assert client.get("/api/ai/models", headers=user).json()["papers"] is True


def test_test_papers(client, user):
    r = client.post("/api/papers/search", headers=user, json={"query": "retrieval augmented generation", "limit": 4, "test": True})
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["source"] == "test" and len(data["papers"]) == 4
    p = data["papers"][0]
    assert p["title"] and p["authors"] and isinstance(p["year"], int)
    # The same query gives the same papers, so a paper can be written again with the same references.
    again = client.post("/api/papers/search", headers=user, json={"query": "retrieval augmented generation", "limit": 4, "test": True}).json()
    assert [x["id"] for x in again["papers"]] == [x["id"] for x in data["papers"]]


def test_test_papers_only_with_test_model(client, user, monkeypatch):
    from app.config import get_settings
    monkeypatch.setattr(get_settings(), "mock_ai", False)
    r = client.post("/api/papers/search", headers=user, json={"query": "graph neural networks", "test": True})
    assert r.status_code == 400


def test_needs_sign_in_and_a_query(client, user):
    assert client.post("/api/papers/search", json={"query": "graph neural networks"}).status_code == 401
    assert client.post("/api/papers/search", headers=user, json={"query": "x"}).status_code == 422
    assert client.post("/api/papers/search", headers=user, json={"query": "graphs", "limit": 50}).status_code == 422


def test_semantic_scholar_results_cleaned(client, user, monkeypatch):
    from app.routers import papers
    calls = []

    async def fake_s2(query, limit, year_max=None):
        calls.append(query)
        return [p for p in (papers._from_s2(x) for x in [
            {"paperId": "abc", "title": "Attention is all you need.", "authors": [{"name": "Ashish Vaswani"}], "year": 2017,
             "venue": "NeurIPS", "externalIds": {"DOI": "10.5555/3295222"}, "abstract": "  The dominant  models ", "citationCount": 100},
            {"paperId": "no-year", "title": "Undated", "authors": [{"name": "A B"}], "year": None},
            {"paperId": "no-authors", "title": "Nobody", "authors": [], "year": 2020},
            {"paperId": "no-title", "title": "", "authors": [{"name": "A B"}], "year": 2020}]) if p]

    monkeypatch.setattr(papers, "search_s2", fake_s2)
    r = client.post("/api/papers/search", headers=user, json={"query": "  transformer   attention ", "year_max": 2020})
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["source"] == "semanticscholar"
    assert len(data["papers"]) == 1
    p = data["papers"][0]
    assert p["title"] == "Attention is all you need" and p["doi"] == "10.5555/3295222"
    assert p["url"] == "https://doi.org/10.5555/3295222" and p["abstract"] == "The dominant models"
    # Cached: the same search again doesn't call Semantic Scholar (a different year cutoff is a new search).
    client.post("/api/papers/search", headers=user, json={"query": "transformer attention", "year_max": 2020})
    assert calls == ["transformer attention"]


def test_openalex_when_semantic_scholar_fails(client, user, monkeypatch):
    from app.routers import papers

    async def down(query, limit, year_max=None):
        raise httpx.ConnectError("down")

    async def fake_oa(query, limit, year_max=None):
        return [papers._from_openalex({
            "id": "https://openalex.org/W1", "display_name": "Deep residual learning", "publication_year": 2016,
            "authorships": [{"author": {"display_name": "Kaiming He"}}], "doi": "https://doi.org/10.1109/cvpr.2016.90",
            "primary_location": {"source": {"display_name": "CVPR"}, "landing_page_url": "https://example.org/resnet"},
            "abstract_inverted_index": {"Deeper": [0], "networks": [1], "are": [2], "hard": [3]}, "cited_by_count": 9})]

    monkeypatch.setattr(papers, "search_s2", down)
    monkeypatch.setattr(papers, "search_openalex", fake_oa)
    data = client.post("/api/papers/search", headers=user, json={"query": "residual networks"}).json()
    assert data["source"] == "openalex"
    p = data["papers"][0]
    assert p["id"] == "oa:W1" and p["doi"] == "10.1109/cvpr.2016.90" and p["venue"] == "CVPR"
    assert p["abstract"] == "Deeper networks are hard"


def test_both_sources_down(client, user, monkeypatch):
    from app.routers import papers

    async def down(query, limit, year_max=None):
        raise httpx.ConnectError("down")

    monkeypatch.setattr(papers, "search_s2", down)
    monkeypatch.setattr(papers, "search_openalex", down)
    assert client.post("/api/papers/search", headers=user, json={"query": "residual networks"}).status_code == 502


def test_year_cutoff_sent_to_the_sources(client, user, monkeypatch):
    from app.routers import papers
    seen = []

    async def fake_s2(query, limit, year_max=None):
        seen.append(year_max)
        return []

    async def fake_oa(query, limit, year_max=None):
        seen.append(year_max)
        return []

    monkeypatch.setattr(papers, "search_s2", fake_s2)
    monkeypatch.setattr(papers, "search_openalex", fake_oa)
    r = client.post("/api/papers/search", headers=user, json={"query": "graph neural networks", "year_max": 2021})
    assert r.status_code == 200 and seen == [2021, 2021]   # Semantic Scholar found nothing, so OpenAlex was asked too
    test = client.post("/api/papers/search", headers=user, json={"query": "graph neural networks", "year_max": 2020, "test": True}).json()
    assert test["papers"] and all(p["year"] <= 2020 for p in test["papers"])


def test_title_match_rule():
    from app.routers.papers import best_match, title_ratio
    # PaperOrchestra's examples: the same title, a near title and a different one.
    assert round(title_ratio("Attention Is All You Need", "Attention is All You Need.")) == 100
    assert title_ratio("Sparse Attention for Transformers", "Sparse Attention in Transformers") > 70
    assert title_ratio("Self-Attention", "Attention Is All You Need") < 70
    cands = [{"id": "a", "title": "Linformer: Self-Attention with Linear Complexity", "year": 2020}]
    assert best_match("Linformer", 2020, cands)["id"] == "a"            # a short title inside a longer one
    assert best_match("Deep residual learning for image recognition", 2016, cands) is None


def test_key_papers_verified(client, user, monkeypatch):
    from app.routers import papers

    async def fake_s2(query, limit, year_max=None):
        if "attention" in query.lower():
            return [p for p in [papers._paper(id="s2:1", title="Attention Is All You Need", authors=["Ashish Vaswani"], year=2017,
                                               abstract="The dominant sequence transduction models are based on recurrent networks.")] if p]
        return [p for p in [papers._paper(id="s2:2", title="Something else entirely", authors=["A B"], year=2019)] if p]

    monkeypatch.setattr(papers, "search_s2", fake_s2)
    r = client.post("/api/papers/verify", headers=user, json={"items": [{"title": "Attention is all you need", "year": 2017},
                                                                      {"title": "A paper the model made up about graphs"}]})
    assert r.status_code == 200, r.text
    data = r.json()
    assert [p["id"] for p in data["papers"]] == ["s2:1"]
    assert data["missed"] == ["A paper the model made up about graphs"]
    # A cutoff before the paper's year leaves it out.
    papers._cache.clear()
    late = client.post("/api/papers/verify", headers=user, json={"items": [{"title": "Attention is all you need"}], "year_max": 2016}).json()
    assert late["papers"] == [] and late["missed"] == ["Attention is all you need"]


def test_key_papers_test_mode(client, user):
    r = client.post("/api/papers/verify", headers=user, json={"items": [{"title": "Attention Is All You Need", "year": 2017}], "test": True})
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["source"] == "test" and data["papers"][0]["title"] == "Attention Is All You Need" and data["papers"][0]["year"] == 2017
    assert client.post("/api/papers/verify", headers=user, json={"items": []}).status_code == 422


def test_retracted_papers_left_out():
    from app.routers.papers import _from_openalex
    item = {"id": "https://openalex.org/W9", "display_name": "A retracted study", "publication_year": 2020,
            "authorships": [{"author": {"display_name": "A B"}}], "is_retracted": True}
    assert _from_openalex(item) is None
    assert _from_openalex(dict(item, is_retracted=False)) is not None


def test_free_pdf_links():
    """Each paper carries a free, legal copy when one is known: OpenAlex's open-access PDF, Semantic Scholar's, or arXiv's."""
    from app.routers.papers import _from_openalex, _from_s2
    base = {"display_name": "Graph pooling", "publication_year": 2020, "authorships": [{"author": {"display_name": "A B"}}]}
    assert _from_openalex(dict(base, best_oa_location={"pdf_url": "https://repo.org/p.pdf"}))["pdf"] == "https://repo.org/p.pdf"
    assert _from_openalex(dict(base, primary_location={"is_oa": True, "pdf_url": "https://pub.org/p.pdf"}))["pdf"] == "https://pub.org/p.pdf"
    assert _from_openalex(dict(base, primary_location={"is_oa": False, "pdf_url": "https://pub.org/paywall.pdf"}))["pdf"] == ""
    assert _from_openalex(dict(base, doi="https://doi.org/10.48550/arxiv.1806.08804"))["pdf"] == "https://arxiv.org/pdf/1806.08804"
    s2 = {"paperId": "x", "title": "T", "year": 2019, "authors": [{"name": "C D"}]}
    assert _from_s2(dict(s2, openAccessPdf={"url": "https://s2.org/a.pdf"}))["pdf"] == "https://s2.org/a.pdf"
    assert _from_s2(dict(s2, externalIds={"ArXiv": "1706.03762"}))["pdf"] == "https://arxiv.org/pdf/1706.03762"
    assert _from_s2(dict(s2, openAccessPdf={"url": ""}))["pdf"] == ""
    assert _from_s2(dict(s2, openAccessPdf={"url": "javascript:alert(1)"}))["pdf"] == ""


def test_turned_off(client, user, monkeypatch):
    from app.config import get_settings
    monkeypatch.setattr(get_settings(), "papers_enabled", False)
    assert client.get("/api/ai/models", headers=user).json()["papers"] is False
    assert client.post("/api/papers/search", headers=user, json={"query": "graphs", "test": True}).status_code == 503


def test_mock_paper_agents():
    from app.ai.gateway import mock_answer
    notes = "Graph pooling for molecules. Ours AUC 0.91, GCN 0.84, MLP 0.79 on 1200 compounds."
    outline = json.loads(mock_answer("# What the author wants\n" + notes + "\n\nReply", "paper", 30, "You are the outline agent of Forge Paper"))
    assert outline["kind"] == "empirical" and outline["key_papers"] and "Results" in [s["name"] for s in outline["sections"]]
    figs = json.loads(mock_answer("Sections: Introduction, Method, Results, Conclusion\n\n# The author's notes\n" + notes + "\n\n# Your task now\nPlan",
                                  "paper", 30, "You are the plotting agent of Forge Paper."))["figures"]
    assert [f["kind"] for f in figs] == ["flow", "bar"] and figs[1]["series"][0]["values"] == [0.91, 0.84, 0.79]
    abstract = mock_answer("# The author's notes\n" + notes + "\n\n# Your task now\nWrite the abstract. Then a line \"Highlights:\"", "paper", 30, "You are a section writer of Forge Paper")
    assert "Keywords:" in abstract and "Highlights:" in abstract and "0.91" in abstract
    first = mock_answer("# Figures in this section\nFigure 1 [[fig1]]: x\n\n# Your task now\nWrite section 4 of 6: \"Discussion\".", "paper", 30, "You are a section writer of Forge Paper")
    assert "[[fig1]]" in first and "97.3%" in first          # the unsupported claim the integrity gate must catch
    fixed = mock_answer("# Your task now\nRewrite the section \"Discussion\" in full.", "paper", 30, "You are a section writer of Forge Paper")
    assert "97.3%" not in fixed
    # EMPTY-SECTION: the Introduction comes back as unfinished reasoning only, which tests the retry and the stop.
    empty = mock_answer("# The author's notes\nEMPTY-SECTION\n\n# Your task now\nWrite section 1 of 6: \"Introduction\".", "paper", 30,
                        "You are a section writer of Forge Paper")
    assert empty.startswith("<think>") and "</think>" not in empty and "##" not in empty


def test_paper_purpose_and_test_answers(client, user):
    from app.ai.gateway import mock_answer
    from app.ai.guardrails import action_of
    import json
    outline = json.loads(mock_answer("# What the author wants\nGraph neural networks for chemistry\n\nReply", "paper", 30,
                                     "You are the outline agent of Forge Paper."))
    assert outline["sections"][0]["name"] == "Introduction" and outline["queries"]
    section = mock_answer('# References you may cite\n[@ruiz2021survey] A\n\n# Your task now\nWrite section 2 of 6: "Background".',
                          "paper", 30, "You are a section writer of Forge Paper")
    assert section.startswith("## Background") and "[@ruiz2021survey]" in section
    r1 = json.loads(mock_answer("# Outline\n1. Introduction\n\nReview round 1.", "paper", 30, "You are the reviewer of Forge Paper"))
    r2 = json.loads(mock_answer("# Outline\n1. Introduction\n\nReview round 2.", "paper", 30, "You are the reviewer of Forge Paper"))
    assert r2["scores"]["depth"] > r1["scores"]["depth"]
    # From a finished paper: slides, a poster and viva questions.
    paper = "# Low-cost sensors\n\n## Abstract\nWe build one.\n\n## Introduction\nWater.\n\n## Method\nA probe.\n\n# Your task now\nWrite."
    deck = mock_answer(paper, "paper", 30, "You are the slide writer of Forge Paper.")
    assert deck.startswith("# Low-cost sensors") and deck.count("\n---\n") >= 3 and "# Introduction" in deck and "# Abstract" not in deck
    poster = mock_answer(paper, "paper", 30, "You are the poster writer of Forge Paper.")
    assert poster.startswith("TAKEAWAY:") and "## Method" in poster
    viva = json.loads(mock_answer(paper, "paper", 30, "You are the viva examiner of Forge Paper."))
    assert len(viva["questions"]) >= 5 and all(q["q"] and q["a"] and q["section"] in ("Introduction", "Method") for q in viva["questions"])
    # Paper mode follows Agent mode's guardrail rules.
    cfg = {"rules": {"pii_out": {"on": True, "scope": "agent", "action": "hide"}}, "pii_kinds": ["email"]}
    assert action_of(cfg, "pii_out", "paper") == "hide" and action_of(cfg, "pii_out", "code") is None
    # The paper purpose is accepted by the AI endpoint and streams the test model's answer.
    with client.stream("POST", "/api/ai/stream", headers=user, json={
            "mode": "mock", "purpose": "paper", "messages": [
                {"role": "system", "content": "You are the outline agent of Forge Paper."},
                {"role": "user", "content": "# What the author wants\nGraph neural networks\n\nReply"}]}) as r:
        assert r.status_code == 200, r.read()
        events = [json.loads(line[6:]) for line in r.iter_lines() if line.startswith("data: ")]
    text = "".join(e["text"] for e in events if e["type"] == "delta")
    assert json.loads(text)["sections"][0]["name"] == "Introduction"


# ---- The paper as a venue-format PDF (forge-tex)
def _tex(monkeypatch, handler, **settings):
    from app.config import get_settings
    from app.routers import papers
    s = get_settings()
    monkeypatch.setattr(s, "tex_url", "http://tex.test/")
    monkeypatch.setattr(s, "tex_token", "t0ken")
    for k, v in settings.items():
        monkeypatch.setattr(s, k, v)
    real = httpx.AsyncClient
    monkeypatch.setattr(papers.httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(handler), **kw))


PROJECT = {"files": {"paper.tex": "\\documentclass{article}\\begin{document}Hi\\end{document}", "refs.bib": ""}}


def test_pdf_not_set_up(client, user, monkeypatch):
    from app.config import get_settings
    monkeypatch.setattr(get_settings(), "tex_url", "")
    r = client.post("/api/papers/pdf", headers=user, json=PROJECT)
    assert r.status_code == 503 and "Overleaf" in r.json()["detail"]
    assert client.get("/api/ai/models", headers=user).json()["tex"] is False
    assert client.post("/api/papers/pdf", json=PROJECT).status_code == 401


def test_pdf_made_by_forge_tex(client, user, monkeypatch):
    seen = {}

    def handler(req):
        seen.update(url=str(req.url), auth=req.headers["authorization"], body=json.loads(req.content))
        return httpx.Response(200, json={"ok": True, "pdf": "JVBERi0=", "pages": 4, "seconds": 3.5, "secret": "dropped",
                                         "problems": [{"level": "warning", "message": "1 line sticks out into the margin", "line": None}]})
    _tex(monkeypatch, handler)
    r = client.post("/api/papers/pdf", headers=user, json=PROJECT)
    assert r.status_code == 200, r.text
    d = r.json()
    assert d["ok"] and d["pdf"] == "JVBERi0=" and d["pages"] == 4 and d["problems"][0]["level"] == "warning" and "secret" not in d
    assert seen["url"] == "http://tex.test/compile" and seen["auth"] == "Bearer t0ken"
    assert seen["body"] == {"files": PROJECT["files"], "main": "paper.tex"}
    assert client.get("/api/ai/models", headers=user).json()["tex"] is True


def test_pdf_latex_error_passed_on(client, user, monkeypatch):
    _tex(monkeypatch, lambda req: httpx.Response(200, json={"ok": False, "message": "Undefined control sequence.", "seconds": 2,
                                                            "problems": [{"level": "error", "message": "Undefined control sequence.", "line": 12}]}))
    d = client.post("/api/papers/pdf", headers=user, json=PROJECT).json()
    assert d["ok"] is False and d["message"] == "Undefined control sequence." and d["problems"][0]["line"] == 12 and d["pdf"] == ""


@pytest.mark.parametrize("body", [
    {"files": {"../paper.tex": "x"}, "main": "../paper.tex"},
    {"files": {"paper.tex": "x", "run.sh": "x"}},
    {"files": {"refs.bib": ""}},
    {"files": {"paper.tex": "x" * 1_600_000}},
])
def test_pdf_refuses_odd_projects(client, user, monkeypatch, body):
    _tex(monkeypatch, lambda req: pytest.fail("sent to forge-tex"))
    assert client.post("/api/papers/pdf", headers=user, json=body).status_code in (413, 422)


@pytest.mark.parametrize("answer, code, words", [
    (httpx.ConnectError("down"), 502, "didn't answer"),
    (httpx.ReadTimeout("slow"), 504, "asleep"),
    (httpx.Response(401, json={"detail": "Not allowed."}), 502, "TEX_TOKEN"),
    (httpx.Response(503, json={"detail": "Busy"}), 503, "busy"),
    (httpx.Response(200, text="<html>"), 502, "unexpected"),
])
def test_pdf_maker_problems(client, user, monkeypatch, answer, code, words):
    def handler(req):
        if isinstance(answer, Exception):
            raise answer
        return answer
    _tex(monkeypatch, handler)
    r = client.post("/api/papers/pdf", headers=user, json=PROJECT)
    assert r.status_code == code and words in r.json()["detail"]


def test_pdf_hourly_limit(client, user, monkeypatch):
    _tex(monkeypatch, lambda req: httpx.Response(200, json={"ok": True, "pdf": "JVBERi0=", "pages": 1}), tex_per_hour=2)
    codes = [client.post("/api/papers/pdf", headers=user, json=PROJECT).status_code for _ in range(3)]
    assert codes == [200, 200, 429]


def test_pdf_maker_is_woken_early_and_not_too_often(client, user, monkeypatch):
    from app.routers import papers
    calls = []

    def handler(req):
        calls.append(str(req.url))
        return httpx.Response(200, json={"status": "ok"})
    _tex(monkeypatch, handler)
    monkeypatch.setattr(papers, "_woken", {"at": -1e9})
    assert client.post("/api/papers/pdf/wake", headers=user).json() == {"tex": True, "woken": True}
    assert client.post("/api/papers/pdf/wake", headers=user).json() == {"tex": True, "woken": False}
    for _ in range(50):
        if calls:
            break
        time.sleep(0.02)
    assert calls == ["http://tex.test/health"]
    assert client.post("/api/papers/pdf/wake").status_code == 401
    from app.config import get_settings
    monkeypatch.setattr(get_settings(), "tex_url", "")
    assert client.post("/api/papers/pdf/wake", headers=user).json() == {"tex": False, "woken": False}


def test_check_the_authors_references(client, user, monkeypatch):
    """Bring your own sources and Check my paper: a DOI first, then the title; a DOI of another paper and a made-up title are flagged."""
    from app.routers import papers
    papers._doi_cache.clear()
    real = {"id": "W1", "display_name": "Deep learning", "publication_year": 2015, "doi": "https://doi.org/10.1038/nature14539",
            "authorships": [{"author": {"display_name": "Yann LeCun"}}], "primary_location": {"source": {"display_name": "Nature"}},
            "abstract_inverted_index": {"Deep": [0], "learning": [1], "allows": [2]}, "cited_by_count": 9}
    other = dict(real, id="W2", display_name="Something else entirely about soil chemistry", doi="https://doi.org/10.1000/other1")

    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path.endswith("doi:10.1038/nature14539"):
            return httpx.Response(200, json=real)
        if path.endswith("doi:10.1000/other1"):
            return httpx.Response(200, json=other)
        return httpx.Response(404, json={"error": "not found"})

    real_client = httpx.AsyncClient
    monkeypatch.setattr(papers.httpx, "AsyncClient", lambda **kw: real_client(transport=httpx.MockTransport(handler), **kw))

    async def fake_find(query, limit, test, year_max=None):
        if "residual" in query.lower():
            return "semanticscholar", [{"id": "s2:r", "title": "Deep Residual Learning for Image Recognition", "authors": ["Kaiming He"], "year": 2016,
                                        "venue": "CVPR", "doi": "", "url": "", "abstract": "Deeper networks are harder to train.", "citations": 5, "pdf": ""}]
        return "semanticscholar", []
    monkeypatch.setattr(papers, "find_papers", fake_find)
    r = client.post("/api/papers/check", headers=user, json={"items": [
        {"title": "Deep learning", "doi": "10.1038/nature14539"},
        {"title": "Deep learning", "doi": "10.1000/other1"},
        {"title": "Deep residual learning for image recognition", "year": 2012},
        {"title": "A made up study of everything in the world", "year": 2018},
        {"title": "Deep residual learning for image recognition", "doi": "10.9999/missing"}]})
    assert r.status_code == 200, r.text
    res = r.json()["results"]
    assert [x["status"] for x in res] == ["found", "different", "found", "not_found", "found"]
    assert res[0]["paper"]["venue"] == "Nature" and res[0]["paper"]["abstract"].startswith("Deep learning")
    assert "soil chemistry" in res[1]["note"]
    assert "2016" in res[2]["note"] and "not 2012" in res[2]["note"]
    assert "DOI didn't open" in res[4]["note"]
    # At most 10 a call, signed in, and test answers only with the test model.
    assert client.post("/api/papers/check", headers=user, json={"items": [{"title": "x" * 20}] * 11}).status_code == 422
    assert client.post("/api/papers/check", json={"items": [{"title": "Deep learning"}]}).status_code == 401
    t = client.post("/api/papers/check", headers=user, json={"test": True, "items": [{"title": "Real enough title"}, {"title": "A fake paper here"},
                                                                                       {"title": "Some title", "doi": "10.1/wrong"}]}).json()
    assert [x["status"] for x in t["results"]] == ["found", "not_found", "different"]
