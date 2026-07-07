import os
import time
import shutil
import tempfile
from typing import Optional
from fastapi import FastAPI, File, UploadFile, Form, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

app = FastAPI(title="MarkItDown Service")

# Allow CORS for development
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Temp directory in workspace for conversions
WORKSPACE_TEMP_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "temp")
os.makedirs(WORKSPACE_TEMP_DIR, exist_ok=True)

# Helper function to get MarkItDown instance with custom client/config
def get_markitdown_instance(
    preset: str,
    openai_api_key: Optional[str] = None,
    openai_model: Optional[str] = None,
    llm_prompt: Optional[str] = None,
    az_endpoint: Optional[str] = None,
    az_api_key: Optional[str] = None,
    az_model_or_deployment: Optional[str] = None,
):
    try:
        from markitdown import MarkItDown
    except ImportError:
        raise HTTPException(
            status_code=500,
            detail="markitdown library is not installed. Please run scripts/install.sh first."
        )

    # Initialize client if keys are provided
    llm_client = None
    llm_model = None

    # Determine which client/model to build based on the preset and parameters
    if preset == "ocr-gpt4o" or (openai_api_key and openai_model):
        try:
            from openai import OpenAI
            api_key = openai_api_key or os.environ.get("OPENAI_KEY") or os.environ.get("OPENAI_API_KEY")
            if not api_key:
                raise ValueError("OpenAI API Key is required for this preset/config.")
            llm_client = OpenAI(api_key=api_key)
            llm_model = openai_model or "gpt-4o"
        except Exception as e:
            raise HTTPException(
                status_code=400,
                detail=f"Failed to initialize OpenAI client: {str(e)}"
            )
    elif preset in ("azure-doc-intel", "azure-content") or (az_endpoint and az_api_key):
        # MarkItDown integrates with Azure services. In some versions, it expects environment variables
        # or specific parameters. We set environment variables temporarily if keys are passed.
        if az_endpoint:
            os.environ["AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT"] = az_endpoint
        if az_api_key:
            os.environ["AZURE_DOCUMENT_INTELLIGENCE_KEY"] = az_api_key
            
        # Verify they exist
        if not os.environ.get("AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT") or not os.environ.get("AZURE_DOCUMENT_INTELLIGENCE_KEY"):
            raise HTTPException(
                status_code=400,
                detail="Azure Document Intelligence Endpoint and API Key are required for this preset/config."
            )

    # Instantiate MarkItDown
    try:
        kwargs = {}
        if preset in ("ocr-gpt4o", "azure-doc-intel", "azure-content") or openai_api_key:
            kwargs["enable_plugins"] = True
        
        if llm_client:
            kwargs["llm_client"] = llm_client
            kwargs["llm_model"] = llm_model
            
        md = MarkItDown(**kwargs)
        return md
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail=f"Failed to initialize MarkItDown: {str(e)}"
        )

# Formats endpoint
@app.get("/formats")
def get_formats():
    return {
        "formats": [
            {"ext": ".pdf", "name": "PDF Document", "category": "Documents"},
            {"ext": ".docx", "name": "Word Document", "category": "Documents"},
            {"ext": ".pptx", "name": "PowerPoint Presentation", "category": "Documents"},
            {"ext": ".xlsx", "name": "Excel Spreadsheet", "category": "Spreadsheets"},
            {"ext": ".xls", "name": "Excel (Legacy)", "category": "Spreadsheets"},
            {"ext": ".png", "name": "PNG Image (EXIF/OCR)", "category": "Images"},
            {"ext": ".jpg", "name": "JPEG Image (EXIF/OCR)", "category": "Images"},
            {"ext": ".jpeg", "name": "JPEG Image (EXIF/OCR)", "category": "Images"},
            {"ext": ".wav", "name": "WAV Audio (Speech transcription)", "category": "Audio"},
            {"ext": ".mp3", "name": "MP3 Audio (Speech transcription)", "category": "Audio"},
            {"ext": ".html", "name": "HTML Webpage", "category": "Web & Data"},
            {"ext": ".htm", "name": "HTML Webpage", "category": "Web & Data"},
            {"ext": ".csv", "name": "CSV Data File", "category": "Web & Data"},
            {"ext": ".json", "name": "JSON File", "category": "Web & Data"},
            {"ext": ".xml", "name": "XML File", "category": "Web & Data"},
            {"ext": ".epub", "name": "EPub eBook", "category": "Documents"},
            {"ext": ".zip", "name": "ZIP Archive", "category": "Archives"}
        ]
    }

# YouTube URL normalization helper
def normalize_youtube_url(url: str) -> str:
    import re
    url = url.strip()
    # youtu.be/XYZ
    match = re.match(r'https?://youtu\.be/([^?&]+)', url)
    if match:
        return f"https://www.youtube.com/watch?v={match.group(1)}"
    # youtube.com/shorts/XYZ
    match_shorts = re.match(r'https?://(?:www\.)?youtube\.com/shorts/([^?&]+)', url)
    if match_shorts:
        return f"https://www.youtube.com/watch?v={match_shorts.group(1)}"
    # youtube.com/embed/XYZ
    match_embed = re.match(r'https?://(?:www\.)?youtube\.com/embed/([^?&]+)', url)
    if match_embed:
        return f"https://www.youtube.com/watch?v={match_embed.group(1)}"
    return url

# Presets endpoint
@app.get("/config/presets")
def get_presets():
    return {
        "presets": [
            {
                "id": "default",
                "label": "Default Converter (Fast, Local)",
                "description": "Standard document and file conversion using local parsers. No external API calls.",
                "requires_keys": False,
                "url_only": False,
                "accepted_ext": [".pdf", ".docx", ".pptx", ".xlsx", ".xls", ".html", ".htm", ".csv", ".json", ".xml", ".epub", ".zip", ".txt"]
            },
            {
                "id": "ocr-gpt4o",
                "label": "GPT-4o Vision & OCR",
                "description": "Uses GPT-4o for OCR/transcribing text from scanned PDFs, images, and embedded drawings.",
                "requires_keys": True,
                "url_only": False,
                "accepted_ext": [".pdf", ".png", ".jpg", ".jpeg", ".webp"],
                "fields": ["openai_api_key", "openai_model"]
            },
            {
                "id": "azure-doc-intel",
                "label": "Azure Document Intelligence",
                "description": "Uses Azure Document Intelligence for high-fidelity OCR and table layout extraction.",
                "requires_keys": True,
                "url_only": False,
                "accepted_ext": [".pdf", ".png", ".jpg", ".jpeg", ".docx", ".pptx", ".xlsx"],
                "fields": ["az_endpoint", "az_api_key"]
            },
            {
                "id": "audio-transcription",
                "label": "Speech-to-Text Transcription",
                "description": "Converts audio files (WAV, MP3) using SpeechRecognition.",
                "requires_keys": False,
                "url_only": False,
                "accepted_ext": [".wav", ".mp3"]
            },
            {
                "id": "youtube",
                "label": "YouTube Transcript Fetcher",
                "description": "Extracts video transcripts from a YouTube URL.",
                "requires_keys": False,
                "url_only": True,
                "accepted_ext": []
            }
        ]
    }

# Endpoint to check which server-side environment credentials are configured
@app.get("/config/server-keys")
def get_server_keys():
    return {
        "openai_configured": bool(os.environ.get("OPENAI_API_KEY") or os.environ.get("OPENAI_KEY")),
        "azure_configured": bool(
            os.environ.get("AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT") 
            and os.environ.get("AZURE_DOCUMENT_INTELLIGENCE_KEY")
        )
    }

# Health check
@app.get("/health")
def health():
    # Try importing markitdown to verify installation
    try:
        import markitdown
        md_version = getattr(markitdown, "__version__", "unknown")
        status = "ok"
    except ImportError:
        status = "library_missing"
        md_version = "not_installed"
        
    return {
        "status": status,
        "version": md_version,
        "service": "MarkItDown UI Service"
    }

# File conversion endpoint
@app.post("/convert/file")
async def convert_file(
    file: UploadFile = File(...),
    preset: str = Form("default"),
    openai_api_key: Optional[str] = Form(None),
    openai_model: Optional[str] = Form(None),
    llm_prompt: Optional[str] = Form(None),
    az_endpoint: Optional[str] = Form(None),
    az_api_key: Optional[str] = Form(None),
    az_model_or_deployment: Optional[str] = Form(None)
):
    start_time = time.time()
    suffix = os.path.splitext(file.filename)[1].lower()
    
    # Pre-flight format validation
    preset_accepted_ext = {
        "default": [".pdf", ".docx", ".pptx", ".xlsx", ".xls", ".html", ".htm", ".csv", ".json", ".xml", ".epub", ".zip", ".txt"],
        "ocr-gpt4o": [".pdf", ".png", ".jpg", ".jpeg", ".webp"],
        "azure-doc-intel": [".pdf", ".png", ".jpg", ".jpeg", ".docx", ".pptx", ".xlsx"],
        "audio-transcription": [".wav", ".mp3"],
        "youtube": []
    }
    
    if preset == "youtube":
        raise HTTPException(
            status_code=400,
            detail="The YouTube profile is URL-only. Please input a YouTube link instead of uploading a file."
        )
        
    if preset in preset_accepted_ext and suffix not in preset_accepted_ext[preset]:
        allowed = ", ".join(preset_accepted_ext[preset])
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported format '{suffix}' for the selected profile. Supported formats: {allowed}"
        )
        
    # Secure filename and create temp file in workspace temp dir
    fd, temp_file_path = tempfile.mkstemp(suffix=suffix, dir=WORKSPACE_TEMP_DIR)
    
    try:
        # Write upload to temp file
        with os.fdopen(fd, 'wb') as tmp:
            shutil.copyfileobj(file.file, tmp)
            
        # Get configured MarkItDown instance
        md = get_markitdown_instance(
            preset=preset,
            openai_api_key=openai_api_key,
            openai_model=openai_model,
            llm_prompt=llm_prompt,
            az_endpoint=az_endpoint,
            az_api_key=az_api_key,
            az_model_or_deployment=az_model_or_deployment
        )
        
        # Convert
        result = md.convert(temp_file_path)
        elapsed_ms = int((time.time() - start_time) * 1000)
        
        return {
            "success": True,
            "markdown": result.text_content,
            "filename": file.filename,
            "elapsed_ms": elapsed_ms,
            "preset_used": preset
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
    finally:
        # Clean up temp file
        if os.path.exists(temp_file_path):
            try:
                os.remove(temp_file_path)
            except Exception:
                pass

# URL conversion input model
class UrlConvertRequest(BaseModel):
    url: str
    preset: str = "default"
    openai_api_key: Optional[str] = None
    openai_model: Optional[str] = None
    llm_prompt: Optional[str] = None
    az_endpoint: Optional[str] = None
    az_api_key: Optional[str] = None
    az_model_or_deployment: Optional[str] = None

# URL conversion endpoint
@app.post("/convert/url")
def convert_url(req: UrlConvertRequest):
    start_time = time.time()
    normalized_url = req.url
    if req.preset == "youtube":
        normalized_url = normalize_youtube_url(req.url)
        
    try:
        # If preset is YouTube, bypass MarkItDown and run yt-dlp directly
        if req.preset == "youtube":
            import yt_dlp
            import requests
            
            ydl_opts = {
                'skip_download': True,
                'writesubtitles': True,
                'writeautomaticsub': True,
                'quiet': True,
                'no_warnings': True
            }
            
            with yt_dlp.YoutubeDL(ydl_opts) as ydl:
                info = ydl.extract_info(normalized_url, download=False)
                title = info.get('title', 'Unknown Title')
                views = info.get('view_count', 'Unknown')
                tags = info.get('tags', [])
                keywords = ", ".join(tags) if tags else ""
                duration = info.get('duration_string', '')
                description = info.get('description', '')
                
                # Extract Subtitles
                transcript_text = ""
                subs = info.get('subtitles', {})
                langs_to_try = ['en'] + [l for l in subs.keys() if l != 'en']
                
                auto_subs = info.get('automatic_captions', {})
                auto_langs_to_try = ['en'] + [l for l in auto_subs.keys() if l != 'en']
                
                json3_url = None
                
                # Check manual subtitles
                for lang in langs_to_try:
                    if lang in subs:
                        formats = subs[lang]
                        json3_url = next((f['url'] for f in formats if f.get('ext') == 'json3'), None)
                        if json3_url:
                            break
                            
                # Check auto-generated
                if not json3_url:
                    for lang in auto_langs_to_try:
                        if lang in auto_subs:
                            formats = auto_subs[lang]
                            json3_url = next((f['url'] for f in formats if f.get('ext') == 'json3'), None)
                            if json3_url:
                                break
                                
                if json3_url:
                    r = requests.get(json3_url, timeout=10)
                    data = r.json()
                    text_parts = []
                    for event in data.get('events', []):
                        if 'segs' in event:
                            part = ''.join([seg.get('utf8', '') for seg in event['segs']])
                            text_parts.append(part.strip())
                    transcript_text = ' '.join([p for p in text_parts if p])
                else:
                    transcript_text = "No captions or transcript tracks available for this video."
                
                # Assemble Markdown Document
                markdown = f"# YouTube\n"
                markdown += f"\n## {title}\n"
                
                stats = ""
                if views:
                    stats += f"- **Views:** {views}\n"
                if keywords:
                    stats += f"- **Keywords:** {keywords}\n"
                if duration:
                    stats += f"- **Runtime:** {duration}\n"
                    
                if stats:
                    markdown += f"\n### Video Metadata\n{stats}"
                    
                if description:
                    markdown += f"\n### Description\n{description}\n"
                    
                if transcript_text:
                    markdown += f"\n### Transcript\n{transcript_text}\n"
                    
            elapsed_ms = int((time.time() - start_time) * 1000)
            return {
                "success": True,
                "markdown": markdown,
                "filename": normalized_url,
                "elapsed_ms": elapsed_ms,
                "preset_used": req.preset
            }
            
        # For non-YouTube URLs, use MarkItDown
        md = get_markitdown_instance(
            preset=req.preset,
            openai_api_key=req.openai_api_key,
            openai_model=req.openai_model,
            llm_prompt=req.llm_prompt,
            az_endpoint=req.az_endpoint,
            az_api_key=req.az_api_key,
            az_model_or_deployment=req.az_model_or_deployment
        )
        
        # Convert
        result = md.convert(normalized_url)
        elapsed_ms = int((time.time() - start_time) * 1000)
        
        return {
            "success": True,
            "markdown": result.text_content,
            "filename": normalized_url,
            "elapsed_ms": elapsed_ms,
            "preset_used": req.preset
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

# Mount Frontend static files
frontend_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "frontend")
os.makedirs(frontend_dir, exist_ok=True)
app.mount("/", StaticFiles(directory=frontend_dir, html=True), name="frontend")
