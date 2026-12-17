import type {
  AiProvider,
  AiSettingsView,
  ConnectionTestResult,
  ExtractionDraft,
  FolderNode,
  SaveAiSettingsInput,
  ThemeMode,
} from "../../types";
import { pickCourseColor } from "../lapang/courseColors";
import type { ParsedTimetableClass } from "../lapang/timetable/types";

const BYOK_STORAGE_KEY = "prism.byok.settings";

interface StoredBrowserProfile {
  id: string;
  label: string;
  provider: AiProvider;
  model_id: string;
  base_url: string | null;
}

interface StoredByokConfig {
  provider: AiProvider;
  model_id: string;
  base_url: string | null;
  api_keys: Partial<Record<AiProvider, string>>;
  profiles: StoredBrowserProfile[];
  active_profile_id: string | null;
  profile_keys: Record<string, string>;
}

function defaultLabelFor(provider: AiProvider): string {
  switch (provider) {
    case "gemini":
      return "Google Gemini";
    case "openai":
      return "OpenAI";
    case "anthropic":
      return "Anthropic Claude";
    case "custom":
      return "OpenRouter / Custom";
  }
}

function defaultModelFor(provider: AiProvider): string {
  switch (provider) {
    case "gemini":
      return "gemini-2.5-flash";
    case "openai":
      return "gpt-4o-mini";
    case "anthropic":
      return "claude-sonnet-4-20250514";
    case "custom":
      return "llama3.2";
  }
}

function defaultBaseUrlFor(provider: AiProvider): string {
  switch (provider) {
    case "gemini":
      return "https://generativelanguage.googleapis.com";
    case "openai":
      return "https://api.openai.com/v1";
    case "anthropic":
      return "https://api.anthropic.com";
    case "custom":
      return "http://localhost:11434/v1";
  }
}

function loadConfig(): StoredByokConfig {
  try {
    const raw = localStorage.getItem(BYOK_STORAGE_KEY);
    if (!raw) {
      const defId = "legacy_gemini";
      return {
        provider: "gemini",
        model_id: "gemini-2.5-flash",
        base_url: null,
        api_keys: {},
        profiles: [
          {
            id: defId,
            label: "Google Gemini",
            provider: "gemini",
            model_id: "gemini-2.5-flash",
            base_url: null,
          },
        ],
        active_profile_id: defId,
        profile_keys: {},
      };
    }
    const parsed = JSON.parse(raw) as Partial<StoredByokConfig>;
    const provider = parsed.provider ?? "gemini";
    const api_keys = parsed.api_keys ?? {};
    let profiles = Array.isArray(parsed.profiles) ? parsed.profiles : [];
    const profile_keys: Record<string, string> = { ...(parsed.profile_keys ?? {}) };

    if (profiles.length === 0) {
      const migrated: StoredBrowserProfile[] = [];
      for (const prov of ["gemini", "openai", "anthropic", "custom"] as AiProvider[]) {
        const legacyKey = api_keys[prov];
        if (legacyKey || prov === provider) {
          const id = `legacy_${prov}`;
          migrated.push({
            id,
            label: defaultLabelFor(prov),
            provider: prov,
            model_id: prov === provider ? parsed.model_id || defaultModelFor(prov) : defaultModelFor(prov),
            base_url: prov === provider ? parsed.base_url ?? null : null,
          });
          if (legacyKey) profile_keys[id] = legacyKey;
        }
      }
      profiles = migrated;
    }

    const active_profile_id =
      (parsed.active_profile_id && profiles.some((p) => p.id === parsed.active_profile_id)
        ? parsed.active_profile_id
        : profiles.find((p) => p.provider === provider)?.id ?? profiles[0]?.id) ?? null;

    const activeProf = profiles.find((p) => p.id === active_profile_id);
    return {
      provider: activeProf?.provider ?? provider,
      model_id: activeProf?.model_id ?? (parsed.model_id || defaultModelFor(provider)),
      base_url: activeProf ? activeProf.base_url : parsed.base_url ?? null,
      api_keys,
      profiles,
      active_profile_id,
      profile_keys,
    };
  } catch {
    const defId = "legacy_gemini";
    return {
      provider: "gemini",
      model_id: "gemini-2.5-flash",
      base_url: null,
      api_keys: {},
      profiles: [
        {
          id: defId,
          label: "Google Gemini",
          provider: "gemini",
          model_id: "gemini-2.5-flash",
          base_url: null,
        },
      ],
      active_profile_id: defId,
      profile_keys: {},
    };
  }
}

function getActiveKey(cfg: StoredByokConfig): string {
  if (cfg.active_profile_id && cfg.profile_keys[cfg.active_profile_id]) {
    return cfg.profile_keys[cfg.active_profile_id];
  }
  return cfg.api_keys[cfg.provider] ?? "";
}

function saveConfig(cfg: StoredByokConfig): void {
  localStorage.setItem(BYOK_STORAGE_KEY, JSON.stringify(cfg));
}

function maskKey(key: string | undefined): string | null {
  if (!key || key.length < 4) return key ? "••••" : null;
  return `••••${key.slice(-4)}`;
}

export function getBrowserAiSettings(theme: ThemeMode): AiSettingsView {
  const cfg = loadConfig();
  const key = getActiveKey(cfg);
  return {
    provider: cfg.provider,
    model_id: cfg.model_id,
    base_url: cfg.base_url,
    has_api_key: Boolean(key),
    key_hint: maskKey(key || undefined),
    theme,
    active_profile_id: cfg.active_profile_id,
    profiles: cfg.profiles.map((p) => {
      const pk = cfg.profile_keys[p.id] ?? (p.id === `legacy_${p.provider}` ? cfg.api_keys[p.provider] : undefined);
      return {
        id: p.id,
        label: p.label,
        provider: p.provider,
        model_id: p.model_id,
        base_url: p.base_url,
        has_api_key: Boolean(pk),
        key_hint: maskKey(pk),
      };
    }),
  };
}

export function saveBrowserAiSettings(
  input: SaveAiSettingsInput,
  theme: ThemeMode
): AiSettingsView {
  const cfg = loadConfig();
  const label = input.label?.trim() || defaultLabelFor(input.provider);
  const model_id = input.model_id.trim() || defaultModelFor(input.provider);
  const base_url = input.base_url?.trim() || null;

  let targetId = input.profile_id?.trim() || "";
  const existing = targetId ? cfg.profiles.find((p) => p.id === targetId) : undefined;
  if (existing) {
    existing.label = label;
    existing.provider = input.provider;
    existing.model_id = model_id;
    existing.base_url = base_url;
  } else {
    targetId = `prof_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    cfg.profiles.push({
      id: targetId,
      label,
      provider: input.provider,
      model_id,
      base_url,
    });
  }

  if (input.api_key && input.api_key.trim()) {
    cfg.profile_keys[targetId] = input.api_key.trim();
    cfg.api_keys[input.provider] = input.api_key.trim();
  }

  if (input.make_active !== false || !cfg.active_profile_id) {
    cfg.active_profile_id = targetId;
    cfg.provider = input.provider;
    cfg.model_id = model_id;
    cfg.base_url = base_url;
  }

  saveConfig(cfg);
  return getBrowserAiSettings(theme);
}

export function setBrowserActiveAiProfile(profileId: string, theme: ThemeMode): AiSettingsView {
  const cfg = loadConfig();
  const chosen = cfg.profiles.find((p) => p.id === profileId);
  if (!chosen) {
    throw new Error("Selected API key profile was not found.");
  }
  cfg.active_profile_id = chosen.id;
  cfg.provider = chosen.provider;
  cfg.model_id = chosen.model_id;
  cfg.base_url = chosen.base_url;
  saveConfig(cfg);
  return getBrowserAiSettings(theme);
}

export function deleteBrowserAiProfile(profileId: string, theme: ThemeMode): AiSettingsView {
  const cfg = loadConfig();
  cfg.profiles = cfg.profiles.filter((p) => p.id !== profileId);
  delete cfg.profile_keys[profileId];
  if (cfg.active_profile_id === profileId) {
    const next = cfg.profiles[0] ?? null;
    cfg.active_profile_id = next?.id ?? null;
    if (next) {
      cfg.provider = next.provider;
      cfg.model_id = next.model_id;
      cfg.base_url = next.base_url;
    }
  }
  saveConfig(cfg);
  return getBrowserAiSettings(theme);
}

export function deleteBrowserApiKey(provider: AiProvider, theme: ThemeMode): AiSettingsView {
  const cfg = loadConfig();
  if (cfg.active_profile_id) {
    delete cfg.profile_keys[cfg.active_profile_id];
  }
  delete cfg.api_keys[provider];
  saveConfig(cfg);
  return getBrowserAiSettings(theme);
}

function capsFor(provider: AiProvider) {
  switch (provider) {
    case "gemini":
      return { vision: true, pdf: true, audio: true };
    case "openai":
      return { vision: true, pdf: false, audio: false };
    case "anthropic":
      return { vision: true, pdf: true, audio: false };
    case "custom":
      return { vision: false, pdf: false, audio: false };
  }
}

export async function testBrowserAiConnection(): Promise<ConnectionTestResult> {
  const cfg = loadConfig();
  const key = getActiveKey(cfg);
  const caps = capsFor(cfg.provider);
  const start = performance.now();

  if (!key && cfg.provider !== "custom") {
    return {
      ok: false,
      latency_ms: 0,
      message: `No API key saved on this device for ${cfg.provider}.`,
      capabilities: caps,
    };
  }

  try {
    const base = (cfg.base_url || defaultBaseUrlFor(cfg.provider)).replace(/\/+$/, "");
    if (cfg.provider === "gemini") {
      const res = await fetch(
        `${base}/v1beta/models/${encodeURIComponent(cfg.model_id)}:generateContent?key=${encodeURIComponent(key)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: "Reply with OK." }] }],
            generationConfig: { maxOutputTokens: 8 },
          }),
        }
      );
      const ms = Math.round(performance.now() - start);
      if (!res.ok) {
        return {
          ok: false,
          latency_ms: ms,
          message: `HTTP ${res.status}: ${(await res.text()).slice(0, 140)}`,
          capabilities: caps,
        };
      }
      return { ok: true, latency_ms: ms, message: "Gemini connected.", capabilities: caps };
    }

    if (cfg.provider === "anthropic") {
      const res = await fetch(`${base}/v1/messages`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": key,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        },
        body: JSON.stringify({
          model: cfg.model_id,
          max_tokens: 12,
          messages: [{ role: "user", content: "Reply with OK." }],
        }),
      });
      const ms = Math.round(performance.now() - start);
      if (!res.ok) {
        return {
          ok: false,
          latency_ms: ms,
          message: `HTTP ${res.status}: ${(await res.text()).slice(0, 140)}`,
          capabilities: caps,
        };
      }
      return { ok: true, latency_ms: ms, message: "Anthropic connected.", capabilities: caps };
    }

    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (key) headers.Authorization = `Bearer ${key}`;
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: cfg.model_id,
        max_tokens: 12,
        messages: [{ role: "user", content: "Reply with OK." }],
      }),
    });
    const ms = Math.round(performance.now() - start);
    if (!res.ok) {
      return {
        ok: false,
        latency_ms: ms,
        message: `HTTP ${res.status}: ${(await res.text()).slice(0, 140)}`,
        capabilities: caps,
      };
    }
    return { ok: true, latency_ms: ms, message: `${cfg.provider} connected.`, capabilities: caps };
  } catch (err) {
    return {
      ok: false,
      latency_ms: Math.round(performance.now() - start),
      message: err instanceof Error ? err.message : String(err),
      capabilities: caps,
    };
  }
}

function cleanJsonText(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return fenced ? fenced[1].trim() : trimmed;
}

function flattenCourses(tree: FolderNode[]): string {
  return tree
    .map((c) => {
      const topics = c.children.map((t) => `${t.name} (${t.id})`).join(", ");
      return `- Course: ${c.name} (${c.id}) | Topics: ${topics || "none"}`;
    })
    .join("\n");
}

function buildBriefPrompt(tree: FolderNode[], recordingDate?: string | null): string {
  return `You are extracting student assignment tasks into strict JSON for Prism Kanban.
Existing workspace courses/topics:
${flattenCourses(tree) || "(none)"}
${recordingDate ? `Reference recording date: ${recordingDate} (resolve relative deadlines like "next Tuesday" against this date).` : ""}

Return ONLY valid JSON matching:
{
  "assignments": [
    {
      "course_name": "string",
      "topic_name": "string",
      "matched_course_id": "string | null",
      "matched_topic_id": "string | null",
      "assignment": { "title": "string", "due_date": "YYYY-MM-DD | null", "summary": "string | null" },
      "tasks": [
        {
          "title": "string",
          "priority": "Low" | "Medium" | "High",
          "status": "To Do" | "Doing" | "Done",
          "due_date": "YYYY-MM-DD | null",
          "source_timestamp": "MM:SS | null",
          "source_quote": "string | null",
          "notes": "string | null"
        }
      ]
    }
  ]
}`;
}

async function callByokTextOrMedia(params: {
  prompt: string;
  textPayload?: string;
  base64Data?: string;
  mimeType?: string | null;
}): Promise<string> {
  const cfg = loadConfig();
  const key = getActiveKey(cfg);
  if (!key && cfg.provider !== "custom") {
    throw new Error(`No API key configured on this device for ${cfg.provider}. Open Settings to add your key.`);
  }
  const base = (cfg.base_url || defaultBaseUrlFor(cfg.provider)).replace(/\/+$/, "");

  if (cfg.provider === "gemini") {
    const parts: Array<Record<string, unknown>> = [{ text: params.prompt }];
    if (params.textPayload) parts.push({ text: params.textPayload });
    if (params.base64Data && params.mimeType) {
      const cleanB64 = params.base64Data.includes(",")
        ? params.base64Data.split(",")[1]
        : params.base64Data;
      parts.push({ inline_data: { mime_type: params.mimeType, data: cleanB64 } });
    }
    const res = await fetch(
      `${base}/v1beta/models/${encodeURIComponent(cfg.model_id)}:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: { responseMimeType: "application/json" },
        }),
      }
    );
    if (!res.ok) throw new Error(`Gemini error HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    return data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
  }

  if (cfg.provider === "anthropic") {
    if (params.mimeType?.startsWith("audio/")) {
      throw new Error("Anthropic does not support audio extraction. Switch to Google Gemini in Settings.");
    }
    const content: Array<Record<string, unknown>> = [{ type: "text", text: params.prompt }];
    if (params.textPayload) content.push({ type: "text", text: params.textPayload });
    if (params.base64Data && params.mimeType) {
      const cleanB64 = params.base64Data.includes(",")
        ? params.base64Data.split(",")[1]
        : params.base64Data;
      content.push({
        type: params.mimeType === "application/pdf" ? "document" : "image",
        source: { type: "base64", media_type: params.mimeType, data: cleanB64 },
      });
    }
    const res = await fetch(`${base}/v1/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: JSON.stringify({
        model: cfg.model_id,
        max_tokens: 4096,
        messages: [{ role: "user", content }],
      }),
    });
    if (!res.ok) throw new Error(`Anthropic error HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const data = (await res.json()) as { content?: Array<{ text?: string }> };
    return data.content?.[0]?.text ?? "";
  }

  // OpenAI or Custom
  if (params.mimeType?.startsWith("audio/") || params.mimeType === "application/pdf") {
    throw new Error(`${cfg.provider} does not support ${params.mimeType} in browser mode. Use Gemini for audio/PDF.`);
  }
  const userContent: Array<Record<string, unknown>> = [{ type: "text", text: params.prompt }];
  if (params.textPayload) userContent.push({ type: "text", text: params.textPayload });
  if (params.base64Data && params.mimeType?.startsWith("image/")) {
    const url = params.base64Data.startsWith("data:")
      ? params.base64Data
      : `data:${params.mimeType};base64,${params.base64Data}`;
    userContent.push({ type: "image_url", image_url: { url } });
  }
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (key) headers.Authorization = `Bearer ${key}`;
  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: cfg.model_id,
      messages: [{ role: "user", content: userContent }],
    }),
  });
  if (!res.ok) throw new Error(`AI error HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  return data.choices?.[0]?.message?.content ?? "";
}

export async function runBrowserExtraction(params: {
  tree: FolderNode[];
  sourceType: "clipboard_image" | "file_path" | "text" | "file_base64";
  payload: string;
  mimeType?: string | null;
  fileName?: string | null;
  recordingDate?: string | null;
  onProgress?: (stage: "uploading" | "analyzing" | "ready", percent: number, message: string) => void;
}): Promise<ExtractionDraft[]> {
  params.onProgress?.("analyzing", 45, "Analyzing brief with your BYOK model...");
  const prompt = buildBriefPrompt(params.tree, params.recordingDate);
  const raw = await callByokTextOrMedia({
    prompt,
    textPayload: params.sourceType === "text" ? params.payload : undefined,
    base64Data: params.sourceType !== "text" ? params.payload : undefined,
    mimeType: params.mimeType ?? (params.sourceType === "clipboard_image" ? "image/png" : null),
  });

  const parsed = JSON.parse(cleanJsonText(raw)) as { assignments?: ExtractionDraft[] };
  const list = Array.isArray(parsed.assignments) ? parsed.assignments : [];
  params.onProgress?.("ready", 100, `Extracted ${list.length} assignment(s).`);
  return list.map((d) => ({
    ...d,
    source_file: d.source_file ?? params.fileName ?? null,
    tasks: (d.tasks ?? []).map((t) => ({
      ...t,
      priority: t.priority === "High" || t.priority === "Low" ? t.priority : "Medium",
      status: t.status || "To Do",
    })),
  }));
}

export function parseTimetableAiJson(raw: string): ParsedTimetableClass[] {
  const cleaned = cleanJsonText(raw);
  let parsed: {
    classes?: Array<{ name: string; day: number; start: string; end: string; venue?: string }>;
  };
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const firstBrace = raw.indexOf("{");
    const lastBrace = raw.lastIndexOf("}");
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      parsed = JSON.parse(raw.slice(firstBrace, lastBrace + 1));
    } else {
      throw new Error("AI did not return valid timetable JSON.");
    }
  }
  return (parsed.classes ?? []).map((c, idx) => ({
    id: `ai_cls_${idx + 1}`,
    name: c.name,
    day: Math.max(0, Math.min(6, Number(c.day) || 0)) as ParsedTimetableClass["day"],
    start: c.start,
    end: c.end,
    venue: c.venue,
    color: pickCourseColor(c.name),
    confidence: "high",
  }));
}

export async function extractTimetableImageWithByok(
  base64Data: string,
  mimeType: string
): Promise<ParsedTimetableClass[]> {
  const prompt = `Extract all weekly university classes from this timetable screenshot.
Return ONLY valid JSON:
{
  "classes": [
    { "name": "CSC302 Software Engineering", "day": 0, "start": "09:00", "end": "11:00", "venue": "DK2" }
  ]
}
Where "day" is 0=Monday .. 6=Sunday, and start/end are 24-hour "HH:MM".`;
  const raw = await callByokTextOrMedia({ prompt, base64Data, mimeType });
  return parseTimetableAiJson(raw);
}
