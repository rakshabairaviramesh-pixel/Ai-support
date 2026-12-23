import json
import os
from typing import Literal

from dotenv import load_dotenv
from fastapi import FastAPI
from pydantic import BaseModel

load_dotenv()

app = FastAPI(title="AI Support Ticket Triage Service")


class AnalyzeRequest(BaseModel):
    subject: str
    message: str


class AnalyzeResponse(BaseModel):
    category: Literal["Refund", "Shipping", "Billing", "Bug", "General"]
    sentiment: Literal["positive", "neutral", "angry"]
    priority: Literal["low", "medium", "high"]
    suggested_reply: str
    source: Literal["gemini", "rules"]


def classify_with_rules(subject: str, message: str) -> AnalyzeResponse:
    text = f"{subject} {message}".lower()

    if any(word in text for word in ["refund", "return", "money back", "damaged", "broken"]):
        category = "Refund"
        reply = (
            "I'm really sorry about the trouble with your order. "
            "Could you confirm your order number so I can start reviewing your refund right away?"
        )
    elif any(word in text for word in ["ship", "delivery", "tracking", "late", "delayed", "arrived", "package"]):
        category = "Shipping"
        reply = (
            "Thanks for reaching out about your delivery. "
            "I'm checking the latest tracking status for your order and will share an update shortly."
        )
    elif any(word in text for word in ["charge", "billing", "invoice", "payment", "card", "charged twice"]):
        category = "Billing"
        reply = (
            "Thanks for flagging this billing issue. "
            "I'm looking into your recent payment details and will follow up as soon as I confirm what happened."
        )
    elif any(word in text for word in ["bug", "error", "crash", "login", "not working", "can't sign in"]):
        category = "Bug"
        reply = (
            "Sorry you ran into a technical issue. "
            "Could you share the device or browser you're using so our team can reproduce and fix it quickly?"
        )
    else:
        category = "General"
        reply = (
            "Thanks for contacting support! "
            "I've received your message and will be happy to help—could you share any extra details like your order number?"
        )

    angry_words = ["angry", "furious", "terrible", "worst", "unacceptable", "scam", "horrible", "frustrated", "ridiculous"]
    positive_words = ["thanks", "thank you", "great", "love", "awesome", "appreciate"]

    if any(word in text for word in angry_words):
        sentiment = "angry"
    elif any(word in text for word in positive_words):
        sentiment = "positive"
    else:
        sentiment = "neutral"

    urgent_words = ["urgent", "asap", "immediately", "charged twice", "fraud", "cancel now"]
    if sentiment == "angry" or any(word in text for word in urgent_words):
        priority = "high"
    elif category in ("Refund", "Billing", "Shipping", "Bug"):
        priority = "medium"
    else:
        priority = "low"

    return AnalyzeResponse(
        category=category,
        sentiment=sentiment,
        priority=priority,
        suggested_reply=reply,
        source="rules",
    )


def classify_with_gemini(subject: str, message: str) -> AnalyzeResponse | None:
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    model_name = os.getenv("GEMINI_MODEL", "").strip()
    if not api_key or api_key == "your_key_here" or not model_name:
        return None

    try:
        from google import genai

        client = genai.Client(api_key=api_key)
        prompt = (
            "Classify this e-commerce customer support ticket and draft a short, polite reply.\n"
            "Return ONLY raw JSON with these exact keys:\n"
            '- category: one of "Refund", "Shipping", "Billing", "Bug", "General"\n'
            '- sentiment: one of "positive", "neutral", "angry"\n'
            '- priority: one of "low", "medium", "high"\n'
            "- suggested_reply: 1-2 helpful sentences\n\n"
            f"Subject: {subject}\n"
            f"Message: {message}"
        )
        response = client.models.generate_content(
            model=model_name,
            contents=prompt,
        )
        raw = (response.text or "").strip()
        if raw.startswith("```"):
            raw = raw.strip("`").removeprefix("json").strip()
        data = json.loads(raw)
        return AnalyzeResponse(
            category=data["category"],
            sentiment=data["sentiment"],
            priority=data["priority"],
            suggested_reply=data["suggested_reply"],
            source="gemini",
        )
    except Exception as exc:
        print(f"Gemini failed, falling back to rules: {exc}")
        return None


@app.get("/")
def health_check():
    return {"status": "ok", "service": "ai-service"}


@app.post("/analyze", response_model=AnalyzeResponse)
def analyze_ticket(payload: AnalyzeRequest):
    result = classify_with_gemini(payload.subject, payload.message)
    if result is not None:
        return result
    return classify_with_rules(payload.subject, payload.message)