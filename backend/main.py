from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pydantic import BaseModel
from transformers import AutoTokenizer, AutoModelForCausalLM
import torch
import os

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

print("Loading TinyLlama model and tokenizer...")
tokenizer = AutoTokenizer.from_pretrained("TinyLlama/TinyLlama-1.1B-Chat-v1.0")
model = AutoModelForCausalLM.from_pretrained(
    "TinyLlama/TinyLlama-1.1B-Chat-v1.0",
    torch_dtype=torch.float16 if torch.cuda.is_available() else torch.float32,
    device_map="auto"
)
print(f"Model loaded successfully! Using device: {model.device}")


# ─── Pydantic models ──────────────────────────────────────────────────────────

class GenerateRequest(BaseModel):
    prompt: str

class GenerateResponse(BaseModel):
    text: str


# ─── API routes (must be defined BEFORE static files mount) ──────────────────

@app.post("/generate", response_model=GenerateResponse)
async def generate_words(request: GenerateRequest):
    try:
        messages = [{"role": "user", "content": request.prompt}]

        input_ids = tokenizer.apply_chat_template(
            messages,
            add_generation_prompt=True,
            tokenize=True,
            return_tensors="pt",
        ).to(model.device)
        inputs = {"input_ids": input_ids}

        with torch.no_grad():
            outputs = model.generate(
                **inputs,
                max_new_tokens=2000,
                temperature=0.7,
                do_sample=True,
                top_p=0.9,
                repetition_penalty=1.2,
                pad_token_id=tokenizer.eos_token_id
            )

        generated_tokens = outputs[0][input_ids.shape[-1]:]
        generated_text = tokenizer.decode(generated_tokens, skip_special_tokens=True)
        cleaned_text = " ".join(generated_text.split())

        print(f"Generated {len(cleaned_text.split())} words")
        return GenerateResponse(text=cleaned_text)

    except Exception as e:
        print(f"Error: {str(e)}")
        raise HTTPException(status_code=500, detail=f"Error generating text: {str(e)}")


@app.get("/health")
async def health_check():
    return {
        "status": "healthy",
        "model": "TinyLlama/TinyLlama-1.1B-Chat-v1.0",
        "device": str(model.device)
    }


# ─── Serve React frontend ─────────────────────────────────────────────────────

BUILD_DIR = os.path.join(os.path.dirname(__file__), "..", "frontend", "build")

if os.path.exists(BUILD_DIR):
    # Serve static assets (JS, CSS, images)
    app.mount("/static", StaticFiles(directory=os.path.join(BUILD_DIR, "static")), name="static")

    # Catch-all: serve index.html for any unmatched route (React Router support)
    @app.get("/{full_path:path}")
    async def serve_react(full_path: str):
        index = os.path.join(BUILD_DIR, "index.html")
        return FileResponse(index)
else:
    print("⚠  No frontend/build folder found. Run 'npm run build' inside the frontend folder.")
    print("   Until then, only the API endpoints are available.")


# ─── Entry point ──────────────────────────────────────────────────────────────

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)