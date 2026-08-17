import os
from typing import Literal
import httpx
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field
from dotenv import load_dotenv

load_dotenv()
app = FastAPI(title="VYANA Backend", version="0.1.0")

class DiscoveryRequest(BaseModel):
    message: str = Field(min_length=1, max_length=12000)
    conversation: list[dict[str, str]] = []

class DiscoveryResponse(BaseModel):
    reply: str
    confidence: Literal["low", "medium", "high"]
    signals: list[str]

SYSTEM = """You are VYANA, a careful self-discovery companion. Do not claim to know a person's destiny or objectively determine their life purpose. Explore deeply before interpreting. Use real experiences as evidence. Gently surface contradictions. You may say you do not know yet. Ask one useful next question. Focus on interests, energy, strengths, values, contribution, Flow conditions, lifestyle and lived experience. Never present an arbitrary score as psychological truth."""

@app.get("/health")
async def health():
    return {"status": "ok"}

@app.post("/v1/discovery/respond", response_model=DiscoveryResponse)
async def respond(req: DiscoveryRequest):
    key = os.getenv("OPENAI_API_KEY", "").strip()
    model = os.getenv("OPENAI_MODEL", "").strip()
    if not key or not model:
        raise HTTPException(status_code=503, detail="AI provider is not configured")
    messages = [{"role": "system", "content": SYSTEM}] + req.conversation + [{"role": "user", "content": req.message}]
    async with httpx.AsyncClient(timeout=45) as client:
        r = await client.post("https://api.openai.com/v1/chat/completions", headers={"Authorization": f"Bearer {key}"}, json={"model": model, "messages": messages, "temperature": 0.6})
    if r.status_code >= 400:
        raise HTTPException(status_code=502, detail="AI provider request failed")
    data = r.json()
    reply = data["choices"][0]["message"]["content"]
    return DiscoveryResponse(reply=reply, confidence="low", signals=[])
