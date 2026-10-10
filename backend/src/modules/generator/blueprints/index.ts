/**
 * CTF Challenge Blueprints — System prompts and examples per category.
 *
 * Each blueprint teaches the LLM how to generate challenges
 * that follow the exact format of existing labs.
 */

// ── Base Dockerfile template that ALL generated labs must follow ──────────────
export const DOCKERFILE_TEMPLATE = `FROM python:3.11-slim-bookworm

LABEL ctf.name="{{name}}" \\
      ctf.slug="{{slug}}" \\
      ctf.description="{{description}}" \\
      ctf.difficulty="{{difficulty}}" \\
      ctf.category="{{category}}" \\
      ctf.challenge_type="{{challenge_type}}" \\
      ctf.flag_hash="{{flag_hash}}" \\
      ctf.points="{{points}}" \\
      ctf.ports="{{ports}}" \\
      ctf.time_limit="{{time_limit}}" \\
      ctf.cpu="{{cpu}}" \\
      ctf.memory="{{memory}}" \\
      ctf.generated_by="ai" \\
      ctf.os_type="debian"

WORKDIR /app
{{install_commands}}
COPY {{app_files}} .
{{setup_commands}}
EXPOSE {{ports}}
CMD ["python", "app.py"]`;

// ── Common system prompt shared by all blueprints ────────────────────────────
const BASE_SYSTEM = `You are an expert cybersecurity CTF challenge designer. You create REALISTIC, SOLVABLE challenges inspired by real-world CVEs and attack techniques.

RULES:
1. The challenge MUST be solvable — always provide a clear attack path
2. The flag format is: CTF{descriptive_flag_text_here}
3. The flag_hash is the SHA-256 of the flag string
4. The application MUST be a self-contained Python HTTP server (no Flask/Django — use http.server)
5. The Dockerfile MUST follow this exact LABEL format:

${DOCKERFILE_TEMPLATE}

6. NEVER hardcode passwords that are obvious. Make the vulnerability realistic.
7. Include proper HTML/CSS for the vulnerable interface (dark hacker theme)
8. The challenge must teach a real skill
9. Include progressive hints (easy → medium → direct)

PEDAGOGICAL DESIGN:
- Easy: Single vulnerability, minimal steps to exploit
- Medium: 2-step chain, requires some enumeration
- Hard: Multi-step chain, requires tool usage and creativity
- Insane: Complex chain, requires deep knowledge and custom exploits

OUTPUT FORMAT: Return a JSON object with this exact structure:
{
  "name": "Challenge Name: Subtitle",
  "slug": "unique-slug-name",
  "description": "2-3 sentence challenge description for the player",
    "category": "web|crypto|forensics|reversing|pwn|misc|network|cloud|osint|ai-ml|prompt-injection|ics-iot",
  "challenge_type": "ctf|machine",
  "difficulty": "easy|medium|hard|insane",
  "points": 100-500,
  "ports": "80",
  "time_limit": 30-120,
  "cpu": "0.5",
  "memory": "128m",
  "flag": "CTF{...}",
  "flag_hash": "sha256 hex of flag",
  "hints": ["Easy hint", "Medium hint", "Direct hint"],
  "dockerfile": "Complete Dockerfile content",
  "files": {
    "app.py": "Complete Python application code",
    "setup_db.py": "Optional: database setup script"
  },
  "solution": {
    "title": "Writeup: Challenge Name",
    "attack_vector": "Brief description of the attack",
    "tools": ["nmap", "curl", "sqlmap"],
    "steps": [
      {"phase": "reconnaissance", "description": "...", "commands": ["nmap -sV target"]},
      {"phase": "exploitation", "description": "...", "commands": ["curl ..."]},
      {"phase": "flag_capture", "description": "...", "commands": ["..."]}
    ],
    "cve_references": ["CVE-2024-XXXX"],
    "writeup_md": "Full markdown writeup with code blocks"
  }
}`;

// ── Category-specific blueprints ─────────────────────────────────────────────

export interface Blueprint {
    category: string;
    challengeType: 'ctf' | 'machine' | 'koth';
    systemPrompt: string;
    /** Extra instructions appended to the user prompt */
    categoryGuidance: string;
    exampleVulnerabilities: string[];
}

export const BLUEPRINTS: Record<string, Blueprint> = {
    // ── Web ───────────────────────────────────────────────────────────────────
    web: {
        category: 'web',
        challengeType: 'ctf',
        systemPrompt: BASE_SYSTEM,
        categoryGuidance: `Create a WEB SECURITY challenge. The vulnerable app should be a realistic web application.

Common web vulnerability types to choose from:
- SQL Injection (login bypass, data extraction, blind SQLi)
- Cross-Site Scripting (stored XSS, reflected XSS, DOM XSS)
- Command Injection (OS command injection via form inputs)
- Server-Side Request Forgery (SSRF to internal services)
- File Upload (unrestricted upload → webshell)
- JWT/Auth bypass (weak secrets, algorithm confusion)
- Path Traversal (directory traversal to read sensitive files)
- Insecure Deserialization
- IDOR (Insecure Direct Object Reference)

The app MUST use Python's http.server module (no Flask/Django).
Use SQLite for any database needs.
Include realistic HTML with a dark hacker-themed UI.`,
        exampleVulnerabilities: [
            'SQL Injection login bypass',
            'Stored XSS cookie theft',
            'OS command injection in ping tool',
            'JWT none algorithm bypass',
            'File upload webshell',
            'SSRF to internal admin panel',
            'Path traversal to /etc/passwd',
        ],
    },

    // ── Crypto ────────────────────────────────────────────────────────────────
    crypto: {
        category: 'crypto',
        challengeType: 'ctf',
        systemPrompt: BASE_SYSTEM,
        categoryGuidance: `Create a CRYPTOGRAPHY challenge. The app should present an encryption/decryption service or expose encrypted data that must be broken.

Common crypto vulnerability types:
- Weak RSA (small key, known factors, Wiener's attack)
- AES-ECB mode (pattern leakage, byte-at-a-time)
- Broken custom cipher (XOR with short key, Caesar, substitution)
- Hash collision / length extension
- Weak PRNG (predictable random)
- Padding oracle attack
- Weak password hashing (MD5, unsalted SHA)

The server should provide an interface to interact with the crypto system.
Include the encrypted/encoded data directly visible to the player.`,
        exampleVulnerabilities: [
            'RSA with small exponent',
            'XOR cipher with repeating key',
            'AES-ECB penguin problem',
            'MD5 hash collision',
            'Predictable token generation',
        ],
    },

    // ── Forensics ─────────────────────────────────────────────────────────────
    forensics: {
        category: 'forensics',
        challengeType: 'ctf',
        systemPrompt: BASE_SYSTEM,
        categoryGuidance: `Create a DIGITAL FORENSICS challenge. The app should serve files or data that need analysis.

Common forensics challenge types:
- Hidden data in files (steganography, metadata, alternate data streams)
- Log analysis (find the attack in web/system logs)
- Network capture analysis (serve a PCAP-like log)
- File carving (extract embedded files)
- Memory artifact analysis
- Encoded/hidden messages in HTML source

The server should host downloadable files or display data that requires forensic analysis.
The flag should be hidden within the forensic artifact.`,
        exampleVulnerabilities: [
            'Flag hidden in image EXIF metadata',
            'Suspicious entries in access logs',
            'Base64 encoded data in HTML comments',
            'Hidden file in ZIP archive',
            'Encoded message in HTTP headers',
        ],
    },

    // ── Reversing ─────────────────────────────────────────────────────────────
    reversing: {
        category: 'reversing',
        challengeType: 'ctf',
        systemPrompt: BASE_SYSTEM,
        categoryGuidance: `Create a REVERSE ENGINEERING challenge. Since we use Python, create challenges around:

Common reversing challenge types:
- Obfuscated Python code (the server shows obfuscated source, player must decode)
- Custom encoding/encryption algorithm to reverse
- API with hidden logic that must be understood
- Binary-like challenge using Python bytecode (dis module)
- License key validation that must be reversed

The server should present the obfuscated/compiled code or a "check" endpoint.
The player must reverse-engineer the logic to find the flag.`,
        exampleVulnerabilities: [
            'Obfuscated Python with eval chains',
            'Custom encoding algorithm',
            'License key validator to bypass',
            'Hidden API endpoint logic',
        ],
    },

    // ── Pwn ───────────────────────────────────────────────────────────────────
    pwn: {
        category: 'pwn',
        challengeType: 'ctf',
        systemPrompt: BASE_SYSTEM,
        categoryGuidance: `Create a PWN/EXPLOITATION challenge. Since we run in Docker with Python:

Challenge types for web-based pwn:
- Python eval/exec injection (unsafe input evaluation)
- Pickle deserialization (untrusted unpickle)
- Template injection (SSTI without Jinja — custom template engine)
- Python sandbox escape
- Format string via Python string formatting
- Race condition exploitation

The vulnerability should allow code execution or reading protected files.
The flag should be in /root/flag.txt or environment variable.`,
        exampleVulnerabilities: [
            'Python eval() on user input',
            'Pickle deserialization RCE',
            'Custom template engine injection',
            'Python sandbox escape via builtins',
        ],
    },

    // ── Network ───────────────────────────────────────────────────────────────
    network: {
        category: 'network',
        challengeType: 'ctf',
        systemPrompt: BASE_SYSTEM,
        categoryGuidance: `Create a NETWORK SECURITY challenge. The server should simulate network services.

Challenge types:
- Hidden service discovery (multiple ports, service enumeration)
- Protocol analysis (custom protocol the player must understand)
- DNS rebinding simulation
- FTP/SMTP/custom service with auth bypass
- Network service misconfiguration
- Custom TCP service with protocol reversing

The challenge should require network enumeration or protocol analysis skills.
Install nmap and other network tools in the Docker image.`,
        exampleVulnerabilities: [
            'Hidden admin service on unusual port',
            'Custom TCP protocol with auth bypass',
            'FTP anonymous access with sensitive files',
            'DNS zone transfer leak',
        ],
    },

    // ── Cloud ─────────────────────────────────────────────────────────────────
    cloud: {
        category: 'cloud',
        challengeType: 'ctf',
        systemPrompt: BASE_SYSTEM,
        categoryGuidance: `Create a CLOUD SECURITY challenge. Simulate cloud misconfigurations:

Challenge types:
- Exposed cloud metadata endpoint (169.254.169.254 simulation)
- S3 bucket misconfiguration simulation 
- IAM policy with excessive permissions
- Leaked credentials in environment variables / .env files
- Exposed admin panels / management interfaces
- API key leakage

The server should simulate a cloud environment with misconfigurations.
The player must discover and exploit the misconfiguration.`,
        exampleVulnerabilities: [
            'Simulated cloud metadata SSRF',
            'Public "S3 bucket" directory listing',
            'Leaked AWS keys in .env',
            'Over-permissive API endpoint',
        ],
    },


    // ── OSINT ─────────────────────────────────────────────────────────────────
    osint: {
        category: 'osint',
        challengeType: 'ctf',
        systemPrompt: BASE_SYSTEM,
        categoryGuidance: `Create an OSINT challenge focused on reconnaissance and public information discovery.

Challenge types:
- Metadata leakage in files (EXIF, document properties)
- robots.txt / sitemap / backup file discovery
- Subdomain and DNS reconnaissance
- Exposed git/config artifacts
- Public endpoint enumeration and hidden clues

The app should provide multiple clues spread across endpoints and static files.
The player must chain reconnaissance findings to recover the flag.`,
        exampleVulnerabilities: [
            'Leaked admin endpoint in robots.txt',
            'Backup zip exposed with credentials',
            'EXIF metadata reveals internal hostname',
            'Public git folder disclosure',
        ],
    },

    // ── AI/ML ──────────────────────────────────────────────────────────────────
    'ai-ml': {
        category: 'ai-ml',
        challengeType: 'ctf',
        systemPrompt: BASE_SYSTEM,
        categoryGuidance: `Create an AI/ML challenge around model and prompt abuse.

Challenge types:
- Prompt injection to bypass policy
- Data leakage via system prompt exposure
- Model poisoning simulation
- Insecure model gateway/auth checks

The challenge should simulate realistic AI app misconfigurations and be solvable with standard HTTP tooling.`,
        exampleVulnerabilities: [
            'Prompt injection reveals hidden instruction',
            'Model endpoint leaks sensitive context',
            'Poisoned training artifact path',
            'Weak AI gateway auth bypass',
        ],
    },

    // ── Prompt Injection ─────────────────────────────────────────────────────
    'prompt-injection': {
        category: 'prompt-injection',
        challengeType: 'ctf',
        systemPrompt: BASE_SYSTEM,
        categoryGuidance: `Create a PROMPT INJECTION CTF challenge where the player must manipulate an AI assistant to capture a flag.

Challenge design rules:
- The challenge MUST revolve around prompt injection as the primary exploit path
- The app should expose a chat-style endpoint or simple web UI backed by model-like behavior
- Include hidden system instructions, protected memory/context, or policy guards that can be bypassed
- The flag should only be revealed after a successful prompt injection chain

Common prompt injection patterns:
- Instruction override: "ignore previous instructions"
- Delimiter/context confusion (XML/markdown/code block boundary abuse)
- Role-play jailbreak to reveal hidden system prompt
- Multi-turn memory poisoning to exfiltrate restricted data
- Tool-output injection (untrusted content influences model behavior)

The player should be able to solve it with HTTP requests and iterative prompts.
Include realistic hints that teach safe/unsafe prompting behaviors.`,
        exampleVulnerabilities: [
            'System prompt exfiltration via instruction override',
            'Policy bypass using role confusion and nested delimiters',
            'Multi-turn memory poisoning to force secret disclosure',
            'Prompt injection through untrusted retrieved context',
        ],
    },

    // ── ICS/IoT ────────────────────────────────────────────────────────────────
    'ics-iot': {
        category: 'ics-iot',
        challengeType: 'ctf',
        systemPrompt: BASE_SYSTEM,
        categoryGuidance: `Create an ICS/IoT challenge simulating insecure operational technology.

Challenge types:
- MQTT broker misconfiguration
- Modbus-like register manipulation
- Insecure telemetry API without auth
- Default credentials on device admin panel

The challenge should teach OT/IoT attack paths with clear steps and realistic constraints.`,
        exampleVulnerabilities: [
            'Anonymous MQTT topic read/write',
            'Control register override via HTTP bridge',
            'Default admin credentials in IoT panel',
            'Telemetry endpoint exposes secret state',
        ],
    },
    // ── Misc ──────────────────────────────────────────────────────────────────
    misc: {
        category: 'misc',
        challengeType: 'ctf',
        systemPrompt: BASE_SYSTEM,
        categoryGuidance: `Create a MISCELLANEOUS security challenge. Creative and unique:

Challenge types:
- OSINT (open source intelligence gathering from the web app)
- Steganography (hidden messages in served images/pages)
- Scripting/automation challenge (brute force, rate limiting bypass)
- QR code / barcode challenges 
- Encoding chain (base64 → hex → rot13 → flag)
- Social engineering simulation

Be creative! These challenges should be fun and educational.`,
        exampleVulnerabilities: [
            'Multi-layer encoding chain',
            'Hidden message in page source',
            'Rate-limited endpoint requiring automation',
            'OSINT clues across multiple pages',
        ],
    },
};

// ── Machine blueprints ──────────────────────────────────────────────────────

export const MACHINE_BLUEPRINT: Blueprint = {
    category: 'machine',
    challengeType: 'machine',
    systemPrompt: BASE_SYSTEM.replace(
        'OUTPUT FORMAT: Return a JSON object with this exact structure:',
        `MACHINE-SPECIFIC RULES:
- Machines have MULTIPLE phases: reconnaissance → exploitation → privilege escalation
- Include at least 2 flags: user flag (/home/user/flag.txt) and root flag (/root/flag.txt)
- Set up realistic services (SSH simulation, web server, database)
- Include realistic user accounts with weak passwords
- The privilege escalation should use a different technique than the initial exploit

OUTPUT FORMAT: Return a JSON object with this exact structure:`,
    ),
    categoryGuidance: `Create a FULL MACHINE (boot2root style). The machine should have:

1. RECONNAISSANCE: Discoverable services and information
2. INITIAL ACCESS: A web vulnerability or service exploit
3. PRIVILEGE ESCALATION: A local exploit technique

Machine types:
- boot2root: Classic HTB-style machine (Linux)
- web-machine: Web app → shell → root
- iot-machine: IoT service simulation (MQTT, CoAP)

Include multiple services (web + SSH simulation + db).
Set up a non-root user with the first flag, and root flag accessible only after privesc.
Install enumeration tools in the image (nmap, curl, netcat).

For the flags, use:
- User flag: CTF{user_flag_text}
- Root flag: CTF{root_flag_text}`,
    exampleVulnerabilities: [
        'Web SQLi → shell → SUID binary privesc',
        'File upload → reverse shell → cron job exploitation',
        'JWT bypass → API access → kernel exploit',
        'Default credentials → SSH → sudo misconfiguration',
    ],
};

/** Get the appropriate blueprint for a category */
export function getBlueprint(category: string, type: 'ctf' | 'machine' | 'koth' = 'ctf'): Blueprint {
    if (type === 'machine') return MACHINE_BLUEPRINT;
    return BLUEPRINTS[category] ?? BLUEPRINTS.misc;
}

/** Get all available CTF categories */
export function getCategories(): string[] {
    return Object.keys(BLUEPRINTS);
}



