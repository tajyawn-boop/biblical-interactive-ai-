// =============================================================
//  /api/generate.js  —  Vercel Serverless Function
//
//  Runs ON VERCEL'S SERVER, never in the user's browser.
//  Reads the secret key from the Vercel Environment Variable
//  GEMINI_API_KEY. The key is NEVER in this file and NEVER sent
//  to the website.
//
//  The website sends:    { mode, query }
//    mode = "event" | "person" | "topic"
//  This returns:         { data }   (parsed JSON)  or { error }
// =============================================================

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "POST 요청만 허용됩니다." });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      error: "서버에 API 키가 설정되어 있지 않습니다. (GEMINI_API_KEY)",
    });
  }

  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); }
    catch (e) { return res.status(400).json({ error: "잘못된 요청 형식입니다." }); }
  }

  const mode = body && body.mode;
  const query = body && (body.query || "").toString().trim();

  if (!query || !mode) {
    return res.status(400).json({ error: "주제와 모드가 필요합니다." });
  }
  if (query.length > 120) {
    return res.status(400).json({ error: "검색어가 너무 깁니다." });
  }

  // ---- Build the prompt depending on mode ----
  const base =
    "당신은 성경과 교회 역사에 정통한 교사입니다. 한국 교회의 청소년부 학생들을 위해 " +
    "정확하고, 따뜻하며, 이해하기 쉬운 한국어로 설명합니다. 개신교 개혁주의 관점을 존중합니다. " +
    "연대가 불확실하거나 학자마다 견해가 다른 경우, 단정하지 말고 '약', '전통적으로' 같은 표현을 쓰세요. " +
    "성경에 근거가 없는 내용은 지어내지 마세요. ";

  let instruction;
  if (mode === "event") {
    instruction = base +
      `다음 성경 사건에 대한 타임라인 카드를 만들어 주세요: "${query}".\n` +
      `반드시 아래 JSON 형식으로만, 다른 말 없이 응답하세요:\n` +
      `{"icon":"적절한 이모지 1개","date":"시대나 추정 연대","name":"사건 이름","ref":"성경 구절","body":["설명 문단 1","설명 문단 2"],"note":"한 줄 핵심 메모 (없으면 빈 문자열)"}`;
  } else if (mode === "person") {
    instruction = base +
      `다음 성경 또는 교회 역사 인물에 대한 카드를 만들어 주세요: "${query}".\n` +
      `반드시 아래 JSON 형식으로만, 다른 말 없이 응답하세요:\n` +
      `{"icon":"인물에 어울리는 이모지 1개","date":"활동 시대나 생몰 연대","name":"인물 이름","ref":"관련 성경 구절 또는 출처","body":["누구인지/무엇을 했는지 1","핵심 일화나 의미 2"],"note":"기억할 한 줄 메모"}`;
  } else { // topic
    instruction = base +
      `다음 주제에 대한 미니 타임라인(3~5개의 핵심 사건)을 시대 순으로 만들어 주세요: "${query}".\n` +
      `반드시 아래 JSON 형식으로만, 다른 말 없이 응답하세요:\n` +
      `{"title":"타임라인 제목","items":[{"icon":"이모지","date":"연대","name":"사건명","ref":"성경 구절","summary":"1~2문장 요약"}]}`;
  }

  const model = "gemini-2.5-flash";
  const url =
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  try {
    const gResp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: instruction }] }],
        generationConfig: { temperature: 0.4, responseMimeType: "application/json" },
      }),
    });

    if (!gResp.ok) {
      if (gResp.status === 429) {
        return res.status(429).json({
          error: "요청이 너무 많습니다. 잠시 후 다시 시도해주세요. (무료 사용량 초과일 수 있으며, 약 24시간 후 초기화됩니다.)",
        });
      }
      if (gResp.status === 400) {
        return res.status(400).json({ error: "서버의 API 키가 유효하지 않거나 요청이 잘못되었습니다." });
      }
      const t = await gResp.text();
      return res.status(gResp.status).json({ error: `생성 서버 오류 (${gResp.status}).`, detail: t.slice(0,300) });
    }

    const result = await gResp.json();
    let text =
      result?.candidates?.[0]?.content?.parts?.[0]?.text || "";

    if (!text) {
      return res.status(502).json({ error: "생성 결과를 받지 못했습니다. 다시 시도해주세요." });
    }

    // strip code fences if present, then parse
    text = text.replace(/```json|```/g, "").trim();
    let data;
    try { data = JSON.parse(text); }
    catch (e) {
      return res.status(502).json({ error: "생성 결과를 해석하지 못했습니다. 다시 시도해주세요." });
    }

    return res.status(200).json({ data });
  } catch (err) {
    return res.status(500).json({ error: "생성 중 오류가 발생했습니다: " + (err.message || err) });
  }
}
