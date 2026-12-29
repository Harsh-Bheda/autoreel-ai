import 'dotenv/config';
import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WORKSPACE_ROOT = path.resolve(__dirname);
const HISTORY_FILE = path.resolve(WORKSPACE_ROOT, 'automation', 'history.json');
const PORT = Number(process.env.PORT || 3000);
const MODEL_NAME = 'gemini-3.5-flash-lite';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const ALLOWED_LANGUAGES = new Set(['English', 'Hindi', 'Gujarati']);

interface RawHistoryItem {
  topic?: unknown;
  title?: unknown;
  date?: unknown;
  createdAt?: unknown;
  language?: unknown;
  voice?: unknown;
  niche?: unknown;
}

const SCRIPT_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    topic: {
      type: 'string',
      description: 'Short, unique canonical topic slug/title used for deduplication in history.json.',
    },
    youtubeTitle: {
      type: 'string',
      description: 'Scroll-stopping YouTube Shorts title under 70 characters (no hashtags inside the title).',
    },
    caption: {
      type: 'string',
      description: 'Engaging 1-2 sentence social caption for YouTube Shorts, Instagram Reels, and Facebook Reels.',
    },
    hashtags: {
      type: 'array',
      items: { type: 'string' },
      description: '6 to 10 relevant hashtags starting with #.',
    },
    estimatedDurationSeconds: {
      type: 'integer',
      description: 'Total estimated spoken runtime in seconds, between 35 and 45.',
    },
    hook: {
      type: 'string',
      description: 'Exact opening hook line spoken in Scene 1 (first 3 seconds).',
    },
    scenes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          sceneNumber: { type: 'integer' },
          role: {
            type: 'string',
            description: 'One of: Hook, Context, Twist, Proof, CTA.',
          },
          durationSeconds: { type: 'integer' },
          narration: {
            type: 'string',
            description: 'Voiceover narration for this scene written naturally in the requested language.',
          },
          imagePrompt: {
            type: 'string',
            description: 'Detailed vertical 9:16 photorealistic AI image generation prompt in English.',
          },
        },
        required: ['sceneNumber', 'role', 'durationSeconds', 'narration', 'imagePrompt'],
      },
      description: 'Exactly 5 consecutive scenes summing to 35-45 seconds.',
    },
  },
  required: [
    'topic',
    'youtubeTitle',
    'caption',
    'hashtags',
    'estimatedDurationSeconds',
    'hook',
    'scenes',
  ],
};

function sanitizeString(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

async function readHistoryFile(): Promise<Array<{
  id: string;
  topic: string;
  title?: string;
  date?: string;
  language?: string;
  voice?: string;
  niche?: string;
}>> {
  const resolved = path.resolve(HISTORY_FILE);
  if (!resolved.startsWith(WORKSPACE_ROOT + path.sep)) {
    throw new Error('History file path escapes workspace root.');
  }

  let rawText: string;
  try {
    rawText = await fs.readFile(resolved, 'utf8');
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      return [];
    }
    throw err;
  }

  const parsed: unknown = JSON.parse(rawText);
  if (!Array.isArray(parsed)) {
    return [];
  }

  return parsed
    .map((entry, idx) => {
      if (typeof entry === 'string') {
        const topic = entry.trim();
        return topic ? { id: `topic-${idx + 1}`, topic } : null;
      }
      if (entry && typeof entry === 'object') {
        const item = entry as RawHistoryItem;
        const topic = sanitizeString(item.topic, 300);
        if (!topic) return null;
        return {
          id: `topic-${idx + 1}`,
          topic,
          title: sanitizeString(item.title, 200) || undefined,
          date: sanitizeString(item.date ?? item.createdAt, 80) || undefined,
          language: sanitizeString(item.language, 40) || undefined,
          voice: sanitizeString(item.voice, 80) || undefined,
          niche: sanitizeString(item.niche, 120) || undefined,
        };
      }
      return null;
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);
}

const FALLBACK_MODELS = [MODEL_NAME, 'gemini-helium'];

async function callGeminiWithRetry(prompt: string, systemInstruction: string) {
  const maxAttemptsPerModel = 2;
  let lastError: unknown;

  for (const model of FALLBACK_MODELS) {
    for (let attempt = 1; attempt <= maxAttemptsPerModel; attempt += 1) {
      try {
        return await ai.interactions.create({
          model,
          input: prompt,
          system_instruction: systemInstruction,
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: SCRIPT_RESPONSE_SCHEMA,
          },
        });
      } catch (err) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err);
        const isTransient = /429|500|502|503|504|unavailable|high demand|overloaded|temporar|timeout/i.test(msg);
        if (!isTransient) {
          throw err;
        }
        if (attempt < maxAttemptsPerModel) {
          await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
        }
      }
    }
  }

  throw lastError;
}

function getFriendlyGeminiError(err: unknown): { status: number; message: string } {
  const rawMessage = err instanceof Error ? err.message : 'Gemini request failed.';
  if (/API_KEY_INVALID|PERMISSION_DENIED|401|403/i.test(rawMessage)) {
    return {
      status: 502,
      message: 'Please check your GEMINI_API_KEY in the Settings > Secrets panel and try again.',
    };
  }
  if (/RESOURCE_EXHAUSTED|429/i.test(rawMessage)) {
    return {
      status: 429,
      message: 'Gemini quota reached. Please wait a moment or check your billing tier in Settings > Secrets.',
    };
  }
  if (/NOT_FOUND|404/i.test(rawMessage)) {
    return {
      status: 502,
      message: `Model "${MODEL_NAME}" was not found for this API configuration.`,
    };
  }
  return {
    status: 502,
    message: rawMessage.slice(0, 260),
  };
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, model: MODEL_NAME });
  });

  app.get('/api/history', async (_req, res) => {
    try {
      const items = await readHistoryFile();
      res.json({
        source: 'automation/history.json',
        count: items.length,
        items,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Could not read automation/history.json.',
      });
    }
  });

  app.post('/api/script/generate', async (req, res) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured. Please add it in Settings > Secrets.',
      });
      return;
    }

    const niche = sanitizeString(req.body?.niche, 140);
    const language = sanitizeString(req.body?.language, 32) || 'English';
    const customAngle = sanitizeString(req.body?.customAngle, 220);

    if (!niche || niche.length < 2) {
      res.status(400).json({
        error: 'Please enter a channel niche (at least 2 characters).',
      });
      return;
    }

    if (!ALLOWED_LANGUAGES.has(language)) {
      res.status(400).json({
        error: 'Language must be English, Hindi, or Gujarati.',
      });
      return;
    }

    try {
      const existingHistory = await readHistoryFile();
      const avoidedTopics = existingHistory.map((item) => item.topic).slice(-40);

      const systemInstruction = [
        'You are an executive short-form video scriptwriter specializing in high-retention 35 to 45 second vertical videos for YouTube Shorts, Instagram Reels, and Facebook Reels.',
        'Always return valid JSON matching the requested schema.',
        'Write all narration, hook, youtubeTitle, and caption naturally in the requested language (use native Devanagari script for Hindi, native Gujarati script for Gujarati, and natural conversational English for English).',
        'Write every imagePrompt in English, optimized for vertical 9:16 photorealistic generation with Flux (no text overlays, no watermarks, crisp cinematic lighting, vertical composition).',
        'Ensure Scene 1 opens immediately with an arresting curiosity hook under 3 seconds (no generic greetings like "Hey guys" or "Welcome back").',
        'Create exactly 5 scenes totaling between 35 and 45 seconds (approx 95 to 125 spoken words total across all 5 scenes).',
      ].join(' ');

      const promptParts = [
        `Channel niche: ${niche}`,
        `Output language: ${language}`,
        customAngle ? `Specific angle or focus: ${customAngle}` : '',
        avoidedTopics.length > 0
          ? `Do NOT repeat or closely paraphrase any of these previously covered topics: ${avoidedTopics.join('; ')}`
          : 'No topics have been published yet—pick a fresh, high-retention evergreen hook.',
        'Generate the complete 5-scene vertical video script now.',
      ].filter(Boolean);

      const interaction = await callGeminiWithRetry(promptParts.join('\n'), systemInstruction);
      const rawOutput = interaction.output_text?.trim();

      if (!rawOutput) {
        res.status(502).json({ error: 'Gemini returned an empty response. Please try again.' });
        return;
      }

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(rawOutput) as Record<string, unknown>;
      } catch {
        res.status(502).json({ error: 'Gemini output was not valid JSON. Please try regenerating.' });
        return;
      }

      const scenes = Array.isArray(parsed.scenes) ? parsed.scenes : [];
      if (scenes.length === 0) {
        res.status(502).json({ error: 'Generated script did not include scenes. Please try again.' });
        return;
      }

      res.json({
        model: MODEL_NAME,
        niche,
        language,
        script: {
          topic: sanitizeString(parsed.topic, 180) || niche,
          youtubeTitle: sanitizeString(parsed.youtubeTitle, 120) || niche,
          caption: sanitizeString(parsed.caption, 420),
          hashtags: Array.isArray(parsed.hashtags)
            ? parsed.hashtags
                .map((h) => sanitizeString(h, 48))
                .filter(Boolean)
                .map((h) => (h.startsWith('#') ? h : `#${h.replace(/\s+/g, '')}`))
                .slice(0, 12)
            : [],
          estimatedDurationSeconds:
            typeof parsed.estimatedDurationSeconds === 'number'
              ? Math.max(30, Math.min(60, Math.round(parsed.estimatedDurationSeconds)))
              : scenes.reduce((acc, s) => acc + (Number((s as { durationSeconds?: unknown }).durationSeconds) || 8), 0),
          hook: sanitizeString(parsed.hook, 280),
          scenes: scenes.slice(0, 5).map((scene, index) => {
            const s = scene as Record<string, unknown>;
            return {
              sceneNumber: typeof s.sceneNumber === 'number' ? s.sceneNumber : index + 1,
              role: sanitizeString(s.role, 32) || ['Hook', 'Context', 'Twist', 'Proof', 'CTA'][index] || 'Scene',
              durationSeconds:
                typeof s.durationSeconds === 'number' && s.durationSeconds > 0
                  ? Math.round(s.durationSeconds)
                  : 8,
              narration: sanitizeString(s.narration, 600),
              imagePrompt: sanitizeString(s.imagePrompt, 600),
            };
          }),
        },
      });
    } catch (err) {
      const friendly = getFriendlyGeminiError(err);
      res.status(friendly.status).json({ error: friendly.message });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(WORKSPACE_ROOT, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`AutoReel AI server listening on http://localhost:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start AutoReel AI server:', err);
  process.exit(1);
});
