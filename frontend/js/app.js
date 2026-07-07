// Crypto Helper for Client-Side Credential Storage
class CryptoHelper {
    static async deriveKey(passphrase, salt) {
        const encoder = new TextEncoder();
        const baseKey = await window.crypto.subtle.importKey(
            "raw",
            encoder.encode(passphrase),
            "PBKDF2",
            false,
            ["deriveKey"]
        );
        return window.crypto.subtle.deriveKey(
            {
                name: "PBKDF2",
                salt: salt,
                iterations: 100000,
                hash: "SHA-256"
            },
            baseKey,
            { name: "AES-GCM", length: 256 },
            false,
            ["encrypt", "decrypt"]
        );
    }

    static async encrypt(plaintext, passphrase) {
        const encoder = new TextEncoder();
        const salt = window.crypto.getRandomValues(new Uint8Array(16));
        const iv = window.crypto.getRandomValues(new Uint8Array(12));
        const key = await this.deriveKey(passphrase, salt);
        
        const ciphertext = await window.crypto.subtle.encrypt(
            { name: "AES-GCM", iv: iv },
            key,
            encoder.encode(plaintext)
        );

        return {
            ciphertext: this.bufToHex(ciphertext),
            salt: this.bufToHex(salt),
            iv: this.bufToHex(iv)
        };
    }

    static async decrypt(encryptedData, passphrase) {
        const decoder = new TextDecoder();
        const salt = this.hexToBuf(encryptedData.salt);
        const iv = this.hexToBuf(encryptedData.iv);
        const ciphertext = this.hexToBuf(encryptedData.ciphertext);
        const key = await this.deriveKey(passphrase, salt);

        const decryptedBuffer = await window.crypto.subtle.decrypt(
            { name: "AES-GCM", iv: iv },
            key,
            ciphertext
        );
        return decoder.decode(decryptedBuffer);
    }

    static bufToHex(buf) {
        return Array.from(new Uint8Array(buf))
            .map(b => b.toString(16).padStart(2, "0"))
            .join("");
    }

    static hexToBuf(hex) {
        const bytes = new Uint8Array(hex.length / 2);
        for (let i = 0; i < hex.length; i += 2) {
            bytes[i / 2] = parseInt(hex.substr(i, 2), 16);
        }
        return bytes.buffer;
    }
}

// App State
const state = {
    fileQueue: [], // Array of File objects
    backendUrl: localStorage.getItem("markitdown_backend_url") || window.location.origin,
    presets: [],
    currentPreset: "default",
    decryptedKeys: null, // Decrypted credentials held only in-memory
    serverKeys: { openai_configured: false, azure_configured: false }, // Fetched from backend
    convertedMarkdown: ""
};

// UI Elements
const els = {
    fileDropSection: document.getElementById("file-drop-section"),
    fileDropZone: document.getElementById("file-drop-zone"),
    fileInput: document.getElementById("file-input"),
    dropPulse: document.getElementById("drop-pulse"),
    fileQueueContainer: document.getElementById("file-queue-container"),
    fileQueue: document.getElementById("file-queue"),
    queueCount: document.getElementById("queue-count"),
    btnClearQueue: document.getElementById("btn-clear-queue"),
    
    urlInputSection: document.getElementById("url-input-section"),
    urlInput: document.getElementById("url-input"),
    
    formatBadges: document.getElementById("format-badges-container"),
    presetSelect: document.getElementById("preset-select"),
    presetDesc: document.getElementById("preset-desc"),
    presetInfoStrip: document.getElementById("preset-info-strip"),
    llmPrompt: document.getElementById("llm-prompt"),
    keysLockStatus: document.getElementById("keys-lock-status"),
    credentialWarning: document.getElementById("credential-warning"),
    btnConvert: document.getElementById("btn-convert"),
    panePreview: document.getElementById("pane-preview"),
    paneSource: document.getElementById("pane-source"),
    sourceCode: document.getElementById("source-code"),
    outputStatsBar: document.getElementById("output-stats-bar"),
    btnCopy: document.getElementById("btn-copy"),
    btnDownload: document.getElementById("btn-download"),
    tabBtns: document.querySelectorAll(".tab-btn"),
    
    // Modals
    modalCredentials: document.getElementById("modal-credentials"),
    modalSettings: document.getElementById("modal-settings"),
    modalUnlock: document.getElementById("modal-unlock"),
    
    // Credentials Modal Inputs
    passphraseInput: document.getElementById("passphrase-input"),
    keyOpenAI: document.getElementById("key-openai"),
    keyAzureEndpoint: document.getElementById("key-azure-endpoint"),
    keyAzureKey: document.getElementById("key-azure-key"),
    btnSaveKeys: document.getElementById("btn-save-keys"),
    btnClearKeys: document.getElementById("btn-clear-keys"),
    
    // Settings Modal Inputs
    backendEndpoint: document.getElementById("backend-endpoint"),
    btnSaveSettings: document.getElementById("btn-save-settings"),
    
    // Unlock Modal Inputs
    unlockPassphrase: document.getElementById("unlock-passphrase"),
    btnUnlockConfirm: document.getElementById("btn-unlock-confirm"),
    btnBypassUnlock: document.getElementById("btn-bypass-unlock"),
    unlockError: document.getElementById("unlock-error"),
    
    // Header Buttons
    btnShowKeys: document.getElementById("btn-show-keys"),
    btnShowSettings: document.getElementById("btn-show-settings")
};

// Initialize App
async function init() {
    setupEventListeners();
    updateLockStatusUI();
    await fetchServerKeys();
    await fetchPresets();
    await fetchFormats();
    
    // Show unlock modal if credentials exist in localStorage
    if (localStorage.getItem("markitdown_encrypted_credentials")) {
        showModal(els.modalUnlock);
    }
}

// Fetch configured server-side keys
async function fetchServerKeys() {
    try {
        const res = await fetch(`${state.backendUrl}/config/server-keys`);
        const data = await res.json();
        state.serverKeys = data;
    } catch (e) {
        console.warn("Failed to fetch server keys configuration:", e);
        state.serverKeys = { openai_configured: false, azure_configured: false };
    }
}

// Event Listeners Setup
function setupEventListeners() {
    // Drop Zone Events
    els.fileDropZone.addEventListener("click", () => els.fileInput.click());
    els.fileDropZone.addEventListener("dragover", (e) => {
        e.preventDefault();
        els.fileDropZone.classList.add("dragover");
    });
    els.fileDropZone.addEventListener("dragleave", () => {
        els.fileDropZone.classList.remove("dragover");
    });
    els.fileDropZone.addEventListener("drop", (e) => {
        e.preventDefault();
        els.fileDropZone.classList.remove("dragover");
        if (e.dataTransfer.files.length > 0) {
            addFilesToQueue(e.dataTransfer.files);
        }
    });
    els.fileInput.addEventListener("change", (e) => {
        if (e.target.files.length > 0) {
            addFilesToQueue(e.target.files);
        }
    });

    // Clear queue button
    els.btnClearQueue.addEventListener("click", () => clearQueue());

    // Preset Selection Change
    els.presetSelect.addEventListener("change", (e) => {
        state.currentPreset = e.target.value;
        updatePresetDetails();
    });

    // Unified CTA Action
    els.btnConvert.addEventListener("click", () => {
        const preset = state.presets.find(p => p.id === state.currentPreset);
        if (preset && preset.url_only) {
            handleUrlConversion();
        } else {
            handleFileConversion();
        }
    });

    // URL input Enter key triggers Unified CTA
    els.urlInput.addEventListener("keypress", (e) => {
        if (e.key === "Enter") {
            const preset = state.presets.find(p => p.id === state.currentPreset);
            if (preset && preset.url_only) {
                handleUrlConversion();
            }
        }
    });

    // Tabs
    els.tabBtns.forEach(btn => {
        btn.addEventListener("click", () => {
            els.tabBtns.forEach(b => b.classList.remove("active"));
            btn.classList.add("active");
            
            const targetTab = btn.getAttribute("data-tab");
            if (targetTab === "preview") {
                els.panePreview.classList.add("active");
                els.paneSource.classList.remove("active");
            } else {
                els.panePreview.classList.remove("active");
                els.paneSource.classList.add("active");
            }
        });
    });

    // Copy / Download Actions
    els.btnCopy.addEventListener("click", () => copyToClipboard());
    els.btnDownload.addEventListener("click", () => downloadMarkdown());

    // Modals visibility triggers
    els.btnShowKeys.addEventListener("click", () => {
        // If keys are already loaded/decrypted, prepopulate inputs
        if (state.decryptedKeys) {
            els.keyOpenAI.value = state.decryptedKeys.openai || "";
            els.keyAzureEndpoint.value = state.decryptedKeys.azure_endpoint || "";
            els.keyAzureKey.value = state.decryptedKeys.azure_key || "";
        } else {
            els.keyOpenAI.value = "";
            els.keyAzureEndpoint.value = "";
            els.keyAzureKey.value = "";
        }
        showModal(els.modalCredentials);
    });

    els.btnShowSettings.addEventListener("click", () => {
        els.backendEndpoint.value = state.backendUrl;
        showModal(els.modalSettings);
    });

    // Close buttons on Modals
    document.querySelectorAll(".modal-close, .modal-cancel-btn").forEach(btn => {
        btn.addEventListener("click", (e) => {
            const modal = e.target.closest(".modal-backdrop");
            hideModal(modal);
        });
    });

    // Credentials Modal Actions
    els.btnSaveKeys.addEventListener("click", () => saveCredentials());
    els.btnClearKeys.addEventListener("click", () => clearCredentials());

    // Settings Save Action
    els.btnSaveSettings.addEventListener("click", () => {
        state.backendUrl = els.backendEndpoint.value.trim() || window.location.origin;
        localStorage.setItem("markitdown_backend_url", state.backendUrl);
        hideModal(els.modalSettings);
        showToast("Connection settings updated");
        fetchPresets(); // refetch with new endpoint
    });

    // Unlock Modal Actions
    els.btnUnlockConfirm.addEventListener("click", () => unlockCredentials());
    els.unlockPassphrase.addEventListener("keypress", (e) => {
        if (e.key === "Enter") unlockCredentials();
    });
    els.btnBypassUnlock.addEventListener("click", () => {
        hideModal(els.modalUnlock);
        showToast("Running session without stored API credentials");
    });
}

// Modal Helpers
function showModal(modal) {
    modal.classList.add("active");
}

function hideModal(modal) {
    modal.classList.remove("active");
}

// Toast indicator helper
function showToast(message, isError = false) {
    // Basic toast overlay
    const toast = document.createElement("div");
    toast.style.position = "fixed";
    toast.style.bottom = "20px";
    toast.style.right = "20px";
    toast.style.backgroundColor = isError ? "var(--danger)" : "var(--panel)";
    toast.style.color = "var(--white)";
    toast.style.border = "1px solid var(--border)";
    toast.style.padding = "10px 20px";
    toast.style.borderRadius = "6px";
    toast.style.zIndex = "1000";
    toast.style.fontFamily = "var(--font-body)";
    toast.style.fontSize = "0.9rem";
    toast.style.boxShadow = "0 4px 12px rgba(0,0,0,0.5)";
    toast.innerText = message;
    
    document.body.appendChild(toast);
    setTimeout(() => {
        toast.remove();
    }, 3000);
}

// Lock Status UI updater
function updateLockStatusUI() {
    const hasKeys = !!localStorage.getItem("markitdown_encrypted_credentials");
    if (hasKeys) {
        if (state.decryptedKeys) {
            els.keysLockStatus.innerText = "🔓 Credentials Unlocked";
            els.keysLockStatus.style.color = "var(--phosphor)";
        } else {
            els.keysLockStatus.innerText = "🔒 Credentials Locked";
            els.keysLockStatus.style.color = "var(--muted)";
        }
    } else {
        els.keysLockStatus.innerText = "🗝️ No Credentials Configured";
        els.keysLockStatus.style.color = "var(--muted)";
    }
}

// Encrypt and save keys in localStorage
async function saveCredentials() {
    const passphrase = els.passphraseInput.value.trim();
    if (!passphrase) {
        alert("A master passphrase is required to encrypt your credentials.");
        return;
    }

    const credentials = {
        openai: els.keyOpenAI.value.trim(),
        azure_endpoint: els.keyAzureEndpoint.value.trim(),
        azure_key: els.keyAzureKey.value.trim()
    };

    try {
        const plaintext = JSON.stringify(credentials);
        const encrypted = await CryptoHelper.encrypt(plaintext, passphrase);
        localStorage.setItem("markitdown_encrypted_credentials", JSON.stringify(encrypted));
        state.decryptedKeys = credentials;
        els.passphraseInput.value = "";
        hideModal(els.modalCredentials);
        updateLockStatusUI();
        updatePresetDetails();
        showToast("API Credentials encrypted and saved successfully");
    } catch (e) {
        alert("Failed to encrypt credentials: " + e.message);
    }
}

// Clear all credentials
function clearCredentials() {
    if (confirm("Are you sure you want to delete all saved credentials?")) {
        localStorage.removeItem("markitdown_encrypted_credentials");
        state.decryptedKeys = null;
        updateLockStatusUI();
        updatePresetDetails();
        hideModal(els.modalCredentials);
        showToast("Stored credentials cleared");
    }
}

// Unlock credentials on page load
async function unlockCredentials() {
    const passphrase = els.unlockPassphrase.value.trim();
    if (!passphrase) {
        els.unlockError.innerText = "Passphrase cannot be empty";
        els.unlockError.style.display = "block";
        return;
    }

    els.unlockError.style.display = "none";
    
    try {
        const stored = localStorage.getItem("markitdown_encrypted_credentials");
        if (!stored) {
            hideModal(els.modalUnlock);
            return;
        }
        const encrypted = JSON.parse(stored);
        const decryptedText = await CryptoHelper.decrypt(encrypted, passphrase);
        state.decryptedKeys = JSON.parse(decryptedText);
        
        hideModal(els.modalUnlock);
        updateLockStatusUI();
        updatePresetDetails();
        showToast("Stored credentials decrypted successfully");
    } catch (e) {
        els.unlockError.innerText = "Invalid passphrase. Please try again.";
        els.unlockError.style.display = "block";
    }
}

// Add Files to Queue
function addFilesToQueue(files) {
    const currentPreset = state.presets.find(p => p.id === state.currentPreset);
    const acceptedExts = currentPreset ? currentPreset.accepted_ext : [];
    
    for (let i = 0; i < files.length; i++) {
        const file = files[i];
        
        // Deduplicate files by checking name and size
        if (!state.fileQueue.some(f => f.name === file.name && f.size === file.size)) {
            // Validate extension
            const ext = file.name.substring(file.name.lastIndexOf(".")).toLowerCase();
            const isSupported = acceptedExts.includes(ext);
            
            state.fileQueue.push({
                fileObj: file,
                supported: isSupported,
                name: file.name,
                size: file.size
            });
        }
    }
    
    // Radial pulse effect on drag & drop / select
    els.dropPulse.classList.remove("active");
    void els.dropPulse.offsetWidth; // Trigger reflow to restart animation
    els.dropPulse.classList.add("active");
    
    renderFileQueue();
}

// Remove single file card from queue
function removeFromQueue(index) {
    state.fileQueue.splice(index, 1);
    renderFileQueue();
}

// Clear entire queue
function clearQueue() {
    state.fileQueue = [];
    renderFileQueue();
}

// Render list of files in the queue
function renderFileQueue() {
    if (state.fileQueue.length === 0) {
        els.fileQueueContainer.style.display = "none";
        els.btnConvert.disabled = true;
        els.btnConvert.querySelector(".btn-run-text").innerText = "Run Conversion";
        els.btnConvert.querySelector(".btn-run-sub").innerText = "Select an input stream first";
        
        // Reset drop zone texts
        els.fileDropZone.querySelector(".drop-zone-text").innerText = "Drag & Drop files here";
        els.fileDropZone.querySelector(".drop-zone-sub").innerHTML = `or <span class="browse-link">browse filesystem</span>`;
        return;
    }
    
    els.fileQueueContainer.style.display = "flex";
    els.queueCount.innerText = state.fileQueue.length;
    els.fileQueue.innerHTML = "";
    
    let hasUnsupported = false;
    
    state.fileQueue.forEach((item, index) => {
        const file = item.fileObj;
        const card = document.createElement("div");
        card.className = "file-card";
        if (!item.supported) {
            card.className += " error";
            hasUnsupported = true;
        }
        card.id = `file-card-${index}`;
        
        const ext = file.name.substring(file.name.lastIndexOf(".")).toLowerCase();
        let icon = "📄";
        if (ext === ".pdf") icon = "📕";
        else if ([".docx", ".doc", ".epub"].includes(ext)) icon = "📘";
        else if ([".pptx", ".ppt"].includes(ext)) icon = "📙";
        else if ([".xlsx", ".xls", ".csv"].includes(ext)) icon = "📊";
        else if ([".png", ".jpg", ".jpeg", ".gif", ".webp"].includes(ext)) icon = "🖼️";
        else if ([".wav", ".mp3"].includes(ext)) icon = "🎵";
        else if (ext === ".zip") icon = "📦";
        
        card.innerHTML = `
            <span class="file-card-icon">${icon}</span>
            <div class="file-card-info">
                <span class="file-card-name" title="${file.name}">${file.name}</span>
                <span class="file-card-size">
                    ${(file.size / 1024).toFixed(1)} KB 
                    ${!item.supported ? '<span style="color:var(--danger)">[Format not supported by profile]</span>' : ''}
                </span>
            </div>
            <button class="file-dismiss" data-index="${index}" aria-label="Remove file">✕</button>
        `;
        
        card.querySelector(".file-dismiss").addEventListener("click", (e) => {
            e.stopPropagation();
            removeFromQueue(index);
        });
        
        els.fileQueue.appendChild(card);
    });
    
    // Enable/Disable convert button based on support
    const count = state.fileQueue.length;
    if (hasUnsupported) {
        els.btnConvert.disabled = true;
        els.btnConvert.querySelector(".btn-run-text").innerText = "Format Error";
        els.btnConvert.querySelector(".btn-run-sub").innerText = "Remove unsupported formats from queue";
    } else {
        els.btnConvert.disabled = false;
        els.btnConvert.querySelector(".btn-run-text").innerText = count === 1 ? "Run Conversion" : `Convert ${count} Files`;
        els.btnConvert.querySelector(".btn-run-sub").innerText = "Ready to transform stream queue";
    }
}

// Fetch Presets from Backend
async function fetchPresets() {
    try {
        const res = await fetch(`${state.backendUrl}/config/presets`);
        const data = await res.json();
        state.presets = data.presets;
        
        // Populate select list
        els.presetSelect.innerHTML = "";
        state.presets.forEach(p => {
            const opt = document.createElement("option");
            opt.value = p.id;
            opt.innerText = p.label;
            els.presetSelect.appendChild(opt);
        });
        
        // Set default preset
        state.currentPreset = "default";
        els.presetSelect.value = "default";
        updatePresetDetails();
    } catch (e) {
        console.error("Failed to fetch presets:", e);
        // Fallback local presets if server offline
        state.presets = [
            {
                "id": "default",
                "label": "Default Converter (Fast, Local)",
                "description": "Standard document and file conversion using local parsers. No external API calls.",
                "requires_keys": false,
                "url_only": false,
                "accepted_ext": [".pdf", ".docx", ".pptx", ".xlsx", ".xls", ".html", ".htm", ".csv", ".json", ".xml", ".epub", ".zip", ".txt"]
            },
            {
                "id": "ocr-gpt4o",
                "label": "GPT-4o Vision & OCR",
                "description": "Uses GPT-4o for OCR/transcribing text from scanned PDFs, images, and embedded drawings.",
                "requires_keys": true,
                "url_only": false,
                "accepted_ext": [".pdf", ".png", ".jpg", ".jpeg", ".webp"]
            },
            {
                "id": "azure-doc-intel",
                "label": "Azure Document Intelligence",
                "description": "Uses Azure Document Intelligence for high-fidelity OCR and table layout extraction.",
                "requires_keys": true,
                "url_only": false,
                "accepted_ext": [".pdf", ".png", ".jpg", ".jpeg", ".docx", ".pptx", ".xlsx"]
            },
            {
                "id": "audio-transcription",
                "label": "Speech-to-Text Transcription",
                "description": "Converts audio files (WAV, MP3) using SpeechRecognition.",
                "requires_keys": false,
                "url_only": false,
                "accepted_ext": [".wav", ".mp3"]
            },
            {
                "id": "youtube",
                "label": "YouTube Transcript Fetcher",
                "description": "Extracts video transcripts from a YouTube URL.",
                "requires_keys": false,
                "url_only": true,
                "accepted_ext": []
            }
        ];
        updatePresetDetails();
    }
}

// Fetch Supported Formats
async function fetchFormats() {
    try {
        const res = await fetch(`${state.backendUrl}/formats`);
        const data = await res.json();
        state.allFormats = data.formats;
        renderSupportedFormats();
    } catch (e) {
        console.error("Failed to fetch formats:", e);
        // Fallback formats if offline
        state.allFormats = [
            {"ext": ".pdf", "name": "PDF Document"},
            {"ext": ".docx", "name": "Word Document"},
            {"ext": ".pptx", "name": "PowerPoint Presentation"},
            {"ext": ".xlsx", "name": "Excel Spreadsheet"},
            {"ext": ".xls", "name": "Excel (Legacy)"},
            {"ext": ".png", "name": "PNG Image"},
            {"ext": ".jpg", "name": "JPEG Image"},
            {"ext": ".jpeg", "name": "JPEG Image"},
            {"ext": ".webp", "name": "WebP Image"},
            {"ext": ".wav", "name": "WAV Audio"},
            {"ext": ".mp3", "name": "MP3 Audio"},
            {"ext": ".html", "name": "HTML Webpage"},
            {"ext": ".htm", "name": "HTML Webpage"},
            {"ext": ".csv", "name": "CSV Data File"},
            {"ext": ".json", "name": "JSON File"},
            {"ext": ".xml", "name": "XML File"},
            {"ext": ".epub", "name": "EPub eBook"},
            {"ext": ".zip", "name": "ZIP Archive"},
            {"ext": ".txt", "name": "Text File"}
        ];
        renderSupportedFormats();
    }
}

// Render supported format badges dynamically based on the current profile
function renderSupportedFormats() {
    if (!state.allFormats) return;
    
    const preset = state.presets.find(p => p.id === state.currentPreset);
    const acceptedExts = preset ? preset.accepted_ext : [];
    const isUrlOnly = preset ? preset.url_only : false;
    
    els.formatBadges.innerHTML = "";
    
    if (isUrlOnly) {
        const span = document.createElement("span");
        span.className = "format-badge";
        span.innerText = "YouTube / Web URL";
        span.title = "Input a URL directly";
        els.formatBadges.appendChild(span);
        return;
    }
    
    state.allFormats.forEach(f => {
        if (!acceptedExts || acceptedExts.length === 0 || acceptedExts.includes(f.ext)) {
            const span = document.createElement("span");
            span.className = "format-badge";
            span.innerText = f.ext;
            span.title = f.name;
            els.formatBadges.appendChild(span);
        }
    });
}

// Update Preset visual Details
function updatePresetDetails() {
    const preset = state.presets.find(p => p.id === state.currentPreset);
    if (!preset) return;
    
    els.presetDesc.innerText = preset.description;
    
    // Toggle layout visibility depending on mode
    if (preset.url_only) {
        els.fileDropSection.style.display = "none";
        els.urlInputSection.style.display = "block";
        els.fileInput.removeAttribute("accept");
        
        // Single CTA setup for URL mode
        els.btnConvert.disabled = !els.urlInput.value.trim();
        els.btnConvert.querySelector(".btn-run-text").innerText = "Fetch Transcript";
        els.btnConvert.querySelector(".btn-run-sub").innerText = "Extracts text from YouTube or Web URL";
    } else {
        els.fileDropSection.style.display = "block";
        els.urlInputSection.style.display = "none";
        
        // Update file picker accept filter dynamically
        if (preset.accepted_ext && preset.accepted_ext.length > 0) {
            els.fileInput.setAttribute("accept", preset.accepted_ext.join(","));
        } else {
            els.fileInput.removeAttribute("accept");
        }
        
        // Re-validate formats currently in queue for this preset
        state.fileQueue.forEach(item => {
            item.supported = preset.accepted_ext.includes(
                item.name.substring(item.name.lastIndexOf(".")).toLowerCase()
            );
        });
        renderFileQueue();
    }
    
    // Render the inline guide strip and update formats list
    renderPresetInfoStrip(preset);
    renderSupportedFormats();
}

// Render Inline Guide & Requirements Strip
function renderPresetInfoStrip(preset) {
    els.presetInfoStrip.style.display = "flex";
    els.presetInfoStrip.classList.remove("warning");
    
    let isConfigured = true;
    let detailsHtml = ``;
    
    if (preset.requires_keys) {
        let hasKeys = false;
        let isServerConfigured = false;
        let setupLabel = "";
        
        if (preset.id === "ocr-gpt4o") {
            hasKeys = !!(state.decryptedKeys && state.decryptedKeys.openai);
            isServerConfigured = !!(state.serverKeys && state.serverKeys.openai_configured);
            setupLabel = "OpenAI API Key";
        } else if (preset.id === "azure-doc-intel") {
            hasKeys = !!(state.decryptedKeys && state.decryptedKeys.azure_endpoint && state.decryptedKeys.azure_key);
            isServerConfigured = !!(state.serverKeys && state.serverKeys.azure_configured);
            setupLabel = "Azure Credentials";
        }
        
        const credentialsMet = hasKeys || isServerConfigured;
        
        if (!credentialsMet) {
            isConfigured = false;
            els.presetInfoStrip.classList.add("warning");
            detailsHtml += `
                <p>⚠️ <strong>Prerequisite Missing:</strong> This profile requires API credentials to run.</p>
                <div class="prereq-list">
                    <div class="prereq-item">
                        <span class="prereq-icon fail">✗</span>
                        <span>${setupLabel} not configured.</span>
                    </div>
                </div>
                <button class="config-link" id="btn-configure-from-strip">Click here to configure credentials in browser</button>
            `;
        } else {
            const metSource = isServerConfigured 
                ? "pre-configured on the backend server environment" 
                : "successfully loaded from browser session vault";
                
            detailsHtml += `
                <p>💡 <strong>Prerequisites met:</strong> Credentials ${metSource}.</p>
                <div class="prereq-list">
                    <div class="prereq-item">
                        <span class="prereq-icon success">✓</span>
                        <span>${setupLabel} is active.</span>
                    </div>
                </div>
            `;
        }
    } else {
        // No keys required
        if (preset.id === "audio-transcription") {
            detailsHtml += `
                <p>🎧 <strong>Requirements:</strong> Converts speech to text locally. Requires system dependency: <code>ffmpeg</code>.</p>
                <p style="font-size: 0.75rem; color: var(--muted); margin-top: 4px;">Supported Formats: <code>.wav</code>, <code>.mp3</code></p>
            `;
        } else if (preset.id === "youtube") {
            detailsHtml += `
                <p>🎥 <strong>Requirements:</strong> Downloads the video title, description, and subtitles transcript directly from YouTube servers.</p>
            `;
        } else {
            detailsHtml += `
                <p>🔒 <strong>Security:</strong> Fast, 100% offline conversion. Your data never leaves this machine.</p>
            `;
        }
    }
    
    els.presetInfoStrip.innerHTML = detailsHtml;
    
    // Bind click event to dynamic configuration link if it exists
    const configLink = document.getElementById("btn-configure-from-strip");
    if (configLink) {
        configLink.addEventListener("click", () => {
            showModal(els.modalCredentials);
        });
    }
    
    // Update LLM warn box
    if (preset.requires_keys && !isConfigured) {
        els.credentialWarning.style.display = "block";
    } else {
        els.credentialWarning.style.display = "none";
    }
}

// Handle File Conversion Sequentially for the Queue
async function handleFileConversion() {
    if (state.fileQueue.length === 0) return;
    
    setConversionLoadingState(true);
    
    let accumulatedMarkdown = "";
    let totalElapsedMs = 0;
    let convertedCount = 0;
    let failedCount = 0;
    
    // Iterate through queued files
    for (let index = 0; index < state.fileQueue.length; index++) {
        const fileItem = state.fileQueue[index];
        const file = fileItem.fileObj;
        const card = document.getElementById(`file-card-${index}`);
        
        if (card) {
            card.classList.remove("done", "error");
            card.classList.add("converting");
            card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
        
        const formData = new FormData();
        formData.append("file", file);
        formData.append("preset", state.currentPreset);
        
        if (state.decryptedKeys) {
            if (state.decryptedKeys.openai) {
                formData.append("openai_api_key", state.decryptedKeys.openai);
                formData.append("openai_model", "gpt-4o");
            }
            if (state.decryptedKeys.azure_endpoint) {
                formData.append("az_endpoint", state.decryptedKeys.azure_endpoint);
            }
            if (state.decryptedKeys.azure_key) {
                formData.append("az_api_key", state.decryptedKeys.azure_key);
            }
        }
        
        const prompt = els.llmPrompt.value.trim();
        if (prompt) {
            formData.append("llm_prompt", prompt);
        }
        
        try {
            const res = await fetch(`${state.backendUrl}/convert/file`, {
                method: "POST",
                body: formData
            });
            
            const data = await res.json();
            if (data.success) {
                if (card) {
                    card.classList.remove("converting");
                    card.classList.add("done");
                }
                
                // Add header divider if converting multiple files
                if (state.fileQueue.length > 1) {
                    accumulatedMarkdown += `# File: ${file.name}\n---\n\n${data.markdown}\n\n\n`;
                } else {
                    accumulatedMarkdown += data.markdown;
                }
                
                totalElapsedMs += data.elapsed_ms;
                convertedCount++;
            } else {
                if (card) {
                    card.classList.remove("converting");
                    card.classList.add("error");
                }
                
                accumulatedMarkdown += `# File: ${file.name}\n---\n**Conversion Error:** ${data.detail || "Transformation failure"}\n\n\n`;
                failedCount++;
            }
        } catch (e) {
            if (card) {
                card.classList.remove("converting");
                card.classList.add("error");
            }
            accumulatedMarkdown += `# File: ${file.name}\n---\n**Network Connection Error:** ${e.message}\n\n\n`;
            failedCount++;
        }
    }
    
    // Output final results
    const finalResult = {
        success: convertedCount > 0,
        markdown: accumulatedMarkdown,
        elapsed_ms: totalElapsedMs,
        preset_used: state.currentPreset
    };
    
    if (finalResult.success) {
        displayConversionResult(finalResult);
        if (failedCount > 0) {
            showToast(`Converted ${convertedCount} files. ${failedCount} files failed.`, true);
        }
    } else {
        showConversionError("All files in queue failed to convert.");
    }
    
    setConversionLoadingState(false);
}

// Handle URL Conversion
async function handleUrlConversion() {
    const url = els.urlInput.value.trim();
    if (!url) {
        alert("Please enter a valid URL.");
        return;
    }
    
    setConversionLoadingState(true);
    
    const payload = {
        url: url,
        preset: state.currentPreset,
        llm_prompt: els.llmPrompt.value.trim() || null
    };
    
    // Attach credentials if decrypted in memory
    if (state.decryptedKeys) {
        if (state.decryptedKeys.openai) {
            payload.openai_api_key = state.decryptedKeys.openai;
            payload.openai_model = "gpt-4o";
        }
        if (state.decryptedKeys.azure_endpoint) {
            payload.az_endpoint = state.decryptedKeys.azure_endpoint;
        }
        if (state.decryptedKeys.azure_key) {
            payload.az_api_key = state.decryptedKeys.azure_key;
        }
    }
    
    try {
        const res = await fetch(`${state.backendUrl}/convert/url`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(payload)
        });
        
        const data = await res.json();
        if (data.success) {
            displayConversionResult(data);
        } else {
            showConversionError(data.detail || "Transformation failure");
        }
    } catch (e) {
        showConversionError(e.message);
    } finally {
        setConversionLoadingState(false);
    }
}

// Set Loading state visuals
function setConversionLoadingState(isLoading) {
    if (isLoading) {
        els.btnConvert.disabled = true;
        els.btnConvert.classList.add("loading");
        els.btnConvert.querySelector(".btn-run-text").innerText = "Transforming...";
        els.btnConvert.querySelector(".btn-run-sub").innerText = "Executing parser engines";
        
        // Disable queue elements while loading
        els.btnClearQueue.disabled = true;
        document.querySelectorAll(".file-dismiss").forEach(b => b.disabled = true);
        
        // Show scanning animation inside outputs
        els.panePreview.innerHTML = `
            <div class="placeholder-msg">
                <div class="placeholder-icon" style="animation: spin 2s infinite linear; display: inline-block;">⚙️</div>
                <p>Running parser engines...</p>
            </div>
        `;
        els.sourceCode.innerText = "Converting queued streams...";
    } else {
        els.btnConvert.classList.remove("loading");
        
        const preset = state.presets.find(p => p.id === state.currentPreset);
        if (preset && preset.url_only) {
            els.btnConvert.disabled = !els.urlInput.value.trim();
            els.btnConvert.querySelector(".btn-run-text").innerText = "Fetch Transcript";
            els.btnConvert.querySelector(".btn-run-sub").innerText = "Extracts text from YouTube or Web URL";
        } else {
            els.btnConvert.disabled = (state.fileQueue.length === 0);
            
            const count = state.fileQueue.length;
            els.btnConvert.querySelector(".btn-run-text").innerText = count <= 1 ? "Run Conversion" : `Convert ${count} Files`;
            els.btnConvert.querySelector(".btn-run-sub").innerText = count > 0 ? "Ready to transform stream queue" : "Select an input stream first";
            
            els.btnClearQueue.disabled = false;
            document.querySelectorAll(".file-dismiss").forEach(b => b.disabled = false);
        }
    }
}

// Display converted output
function displayConversionResult(result) {
    state.convertedMarkdown = result.markdown;
    
    // Parse markdown to HTML using marked.js
    if (window.marked && window.marked.parse) {
        els.panePreview.innerHTML = window.marked.parse(result.markdown);
    } else {
        els.panePreview.innerHTML = `<pre style="white-space: pre-wrap;">${result.markdown}</pre>`;
    }
    
    els.sourceCode.innerText = result.markdown;
    
    const charCount = result.markdown.length;
    els.outputStatsBar.innerText = `Finished: ${charCount} chars in ${result.elapsed_ms}ms (via ${result.preset_used})`;
    
    els.btnCopy.disabled = false;
    els.btnDownload.disabled = false;
    
    showToast("Conversion completed!");
}

// Show conversion error
function showConversionError(message) {
    els.panePreview.innerHTML = `
        <div class="placeholder-msg" style="color: var(--danger);">
            <div class="placeholder-icon">⚠️</div>
            <p>Conversion Failed</p>
            <span style="font-size: 0.85rem; font-family: var(--font-mono); margin-top: 5px;">${message}</span>
        </div>
    `;
    els.sourceCode.innerText = `Error:\n${message}`;
    els.outputStatsBar.innerText = "Conversion error occurred";
    
    els.btnCopy.disabled = true;
    els.btnDownload.disabled = true;
}

// Clipboard action
function copyToClipboard() {
    if (!state.convertedMarkdown) return;
    navigator.clipboard.writeText(state.convertedMarkdown).then(() => {
        showToast("Copied to clipboard");
    }).catch(err => {
        console.error("Failed to copy:", err);
    });
}

// Download markdown file action
function downloadMarkdown() {
    if (!state.convertedMarkdown) return;
    
    const blob = new Blob([state.convertedMarkdown], { type: "text/markdown;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    
    let name = "document";
    if (state.fileQueue.length === 1) {
        name = state.fileQueue[0].name.replace(/\.[^/.]+$/, "");
    } else if (state.fileQueue.length > 1) {
        name = `markitdown_batch_${Date.now()}`;
    }
    link.setAttribute("download", `${name}.md`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

// Start app
window.addEventListener("DOMContentLoaded", init);
