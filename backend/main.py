from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pydantic import BaseModel
from dotenv import load_dotenv
from groq import Groq
import os
import re

# Load .env before anything else
load_dotenv()

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ─── Groq client ──────────────────────────────────────────────────────────────

GROQ_API_KEY = os.getenv("GROQ_API_KEY")
if not GROQ_API_KEY:
    raise RuntimeError("GROQ_API_KEY not found. Make sure your .env file exists in the backend folder.")

client = Groq(api_key=GROQ_API_KEY)
MODEL = "llama-3.3-70b-versatile"

print(f"Groq client ready. Using model: {MODEL}")


# ─── Pydantic models ──────────────────────────────────────────────────────────

class GenerateRequest(BaseModel):
    prompt: str
    mode: str = "words"  # words | punctuation | numbers

class GenerateResponse(BaseModel):
    text: str


# ─── API routes ───────────────────────────────────────────────────────────────

@app.post("/generate", response_model=GenerateResponse)
async def generate_words(request: GenerateRequest):
    try:
        completion = client.chat.completions.create(
            model=MODEL,
            messages=[
                {
                    "role": "system",
                    "content": (
                        "You are a text generator for a typing test. "
                        "Output ONLY the requested text — no introductions, no labels, "
                        "no phrases like 'here is', 'sure', 'certainly', 'sentence 1:', "
                        "no quotation marks around the output, no commentary. "
                        "Start the text immediately and nothing else."
                    )
                },
                {
                    "role": "user",
                    "content": request.prompt
                }
            ],
            temperature=0.8,
            max_tokens=400,
        )

        generated_text = completion.choices[0].message.content.strip()

        # Strip common preamble the model sneaks in
        cleaned = re.sub(
            r"(sentence\s*\d+\s*:|paragraph\s*\d*\s*:|sure[,!.]?|certainly[,!.]?|"
            r"of course[,!.]?|here( is| are|'s)[^:\n]*:|example[:\s]+|output[:\s]+|"
            r"text[:\s]+|story[:\s]+|note[:\s]+)",
            " ", generated_text, flags=re.IGNORECASE
        ).strip()

        # Mode-specific character enforcement
        if request.mode == "words":
            # Lowercase only, no punctuation, no numbers
            cleaned = cleaned.lower()
            cleaned = re.sub(r"[^a-z\s]", " ", cleaned)
        elif request.mode == "numbers":
            # Letters, numbers, basic punctuation
            cleaned = re.sub(r"[^a-zA-Z0-9\s.,!?'\-]", " ", cleaned)
        else:
            # Punctuation mode: letters + punctuation, no numbers
            cleaned = re.sub(r"[^a-zA-Z\s.,!?'\";\-]", " ", cleaned)

        # Collapse whitespace and cap at 250 words
        cleaned = re.sub(r"\s+", " ", cleaned).strip()
        cleaned_text = " ".join(cleaned.split()[:250])

        print(f"Generated {len(cleaned_text.split())} words | mode={request.mode}")
        return GenerateResponse(text=cleaned_text)

    except Exception as e:
        print(f"Error: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error generating text: {str(e)}")


@app.get("/health")
async def health_check():
    return {"status": "healthy", "model": MODEL, "provider": "Groq"}


# ─── Serve React frontend ─────────────────────────────────────────────────────

BUILD_DIR = os.path.join(os.path.dirname(__file__), "..", "frontend", "build")

if os.path.exists(BUILD_DIR):
    app.mount("/static", StaticFiles(directory=os.path.join(BUILD_DIR, "static")), name="static")

    @app.get("/{full_path:path}")
    async def serve_react(full_path: str):
        return FileResponse(os.path.join(BUILD_DIR, "index.html"))
else:
    print("⚠  No frontend/build found. Run 'npm run build' in the frontend folder.")


# ─── Entry point ──────────────────────────────────────────────────────────────

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)