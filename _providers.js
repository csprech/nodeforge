// functions/api/_providers.js
// The one place where per-provider request/response differences live.
// Each provider has a DIFFERENT auth header, request body, and response path.
// Getting any one path wrong returns undefined while the others work — so each
// is mapped explicitly rather than assuming a shared shape.

// ---------- LLM (text) ----------

export async function callLLM({ model, system, prompt }, env) {
  if (model.startsWith('gpt-') || model.startsWith('o1') || model.startsWith('o3')) {
    return openaiChat({ model, system, prompt }, env);
  }
  if (model.startsWith('claude-')) {
    return anthropicChat({ model, system, prompt }, env);
  }
  if (model.startsWith('gemini-')) {
    return geminiChat({ model, system, prompt }, env);
  }
  throw new Error(`Unknown LLM model prefix: ${model}`);
}

async function openaiChat({ model, system, prompt }, env) {
  if (!env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY not set');
  const messages = [];
  if (system) messages.push({ role: 'system', content: system });
  messages.push({ role: 'user', content: prompt });
  const r = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${env.OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ model, messages }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`OpenAI ${r.status}: ${j.error?.message || JSON.stringify(j)}`);
  // response path: choices[0].message.content
  return { text: j.choices?.[0]?.message?.content ?? '' };
}

async function anthropicChat({ model, system, prompt }, env) {
  if (!env.ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY not set');
  const body = {
    model,
    max_tokens: 4096,
    messages: [{ role: 'user', content: prompt }],
  };
  if (system) body.system = system; // Anthropic: system is top-level, NOT a message
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': env.ANTHROPIC_API_KEY,          // NOT Bearer
      'anthropic-version': '2023-06-01',            // required or the call 400s
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`Anthropic ${r.status}: ${j.error?.message || JSON.stringify(j)}`);
  // response path: content[] is an array of blocks; concat the text blocks
  const text = (j.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  return { text };
}

async function geminiChat({ model, system, prompt }, env) {
  if (!env.GOOGLE_API_KEY) throw new Error('GOOGLE_API_KEY not set');
  const body = {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
  };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const r = await fetch(url, {
    method: 'POST',
    headers: {
      'x-goog-api-key': env.GOOGLE_API_KEY,   // key as header (query-param ?key= also works)
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`Gemini ${r.status}: ${j.error?.message || JSON.stringify(j)}`);
  // response path: candidates[0].content.parts[] — text is in parts with a .text field
  const parts = j.candidates?.[0]?.content?.parts || [];
  const text = parts.filter(p => p.text).map(p => p.text).join('');
  return { text };
}

// ---------- Image ----------

export async function callImage({ model, prompt, size }, env) {
  if (model.startsWith('gemini-')) {
    return geminiImage({ model, prompt }, env);        // Nano Banana family
  }
  if (model.startsWith('gpt-image') || model.startsWith('dall-e')) {
    return openaiImage({ model, prompt, size }, env);
  }
  throw new Error(`Unknown image model prefix: ${model}`);
}

async function geminiImage({ model, prompt }, env) {
  if (!env.GOOGLE_API_KEY) throw new Error('GOOGLE_API_KEY not set');
  // Nano Banana generates via the SAME generateContent endpoint as text.
  // The image comes back as base64 inside parts[].inlineData, NOT as a URL.
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
  const r = await fetch(url, {
    method: 'POST',
    headers: {
      'x-goog-api-key': env.GOOGLE_API_KEY,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
    }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`Gemini image ${r.status}: ${j.error?.message || JSON.stringify(j)}`);
  // response path: candidates[0].content.parts[] -> the part with inlineData.data (base64)
  const parts = j.candidates?.[0]?.content?.parts || [];
  const imgPart = parts.find(p => p.inlineData || p.inline_data);
  const inline = imgPart?.inlineData || imgPart?.inline_data;
  if (!inline) {
    // Gemini sometimes refuses and returns only text — surface that instead of a blank
    const txt = parts.filter(p => p.text).map(p => p.text).join('') || 'no image returned';
    throw new Error(`Gemini returned no image: ${txt.slice(0, 200)}`);
  }
  const mime = inline.mimeType || inline.mime_type || 'image/png';
  return { image: `data:${mime};base64,${inline.data}` };
}

async function openaiImage({ model, prompt, size }, env) {
  if (!env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY not set');
  const r = await fetch('https://api.openai.com/v1/images/generations', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${env.OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ model, prompt, size: size || '1024x1024' }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`OpenAI image ${r.status}: ${j.error?.message || JSON.stringify(j)}`);
  // gpt-image-1 returns b64_json by default; dall-e can return url
  const d = j.data?.[0];
  if (d?.b64_json) return { image: `data:image/png;base64,${d.b64_json}` };
  if (d?.url) return { image: d.url };
  throw new Error('OpenAI image: no data returned');
}
