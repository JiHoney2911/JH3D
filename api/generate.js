import { GoogleGenerativeAI } from '@google/generative-ai';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'GEMINI_API_KEY 환경변수가 설정되지 않았습니다.' });
  }

  try {
    const { imageBase64, actionPreset } = req.body;
    if (!imageBase64) return res.status(400).json({ error: '이미지 데이터가 필요합니다.' });

    const base64Data = imageBase64.replace(/^data:image\/\w+;base64,/, '');

    const prompt = `
당신은 2D 캐릭터 또는 일러스트를 분석하여 뼈대(Rigging) 및 애니메이션 관절 좌표를 추출하는 AI입니다.

[요청 애니메이션 프리셋]
${actionPreset || '기본 액션'}

[분석 지침]
- 캐릭터 관절 및 주요 지점(머리, 어깨, 팔꿈치, 손, 골반, 무릎, 발 등) 8개 이상 좌표 추출 (0~100 퍼센트 범위 X, Y).
- 각 관절의 애니메이션 파라미터(진폭 ampX, ampY, 주파수 freq, 위상 phase)를 지정하세요.
- 반드시 아래 JSON 형식으로만 응답하세요 (마크다운 설명 불필요):
{
  "characterType": "캐릭터 설명",
  "skeletonJoints": [
    {"name": "head", "x": 50, "y": 15, "ampX": 3, "ampY": 6, "freq": 1.2, "phase": 0},
    {"name": "chest", "x": 50, "y": 35, "ampX": 2, "ampY": 4, "freq": 1.2, "phase": 0.2},
    {"name": "left_arm", "x": 30, "y": 42, "ampX": 20, "ampY": 15, "freq": 2.5, "phase": 0.5},
    {"name": "right_arm", "x": 70, "y": 42, "ampX": -20, "ampY": 15, "freq": 2.5, "phase": 0.5},
    {"name": "left_leg", "x": 40, "y": 75, "ampX": 10, "ampY": 18, "freq": 1.8, "phase": 0},
    {"name": "right_leg", "x": 60, "y": 75, "ampX": -10, "ampY": 18, "freq": 1.8, "phase": 0.8}
  ]
}
`;

    // gemini-3.5-flash 모델 전용 호출
    const genAI = new GoogleGenerativeAI(apiKey);
    const modelName = 'gemini-3.5-flash';

    try {
      const model = genAI.getGenerativeModel({ model: modelName });
      const result = await model.generateContent([
        prompt,
        { inlineData: { mimeType: 'image/png', data: base64Data } }
      ]);
      if (result && result.response) {
        const text = result.response.text().trim();
        const cleanJson = text.replace(/```json/g, '').replace(/```/g, '').trim();
        return res.status(200).json({ success: true, analysis: JSON.parse(cleanJson) });
      }
    } catch (sdkErr) {
      console.warn(`SDK call for ${modelName} failed, trying REST API...`, sdkErr.message);
    }

    // REST API Fallback (gemini-3.5-flash 전용)
    const restUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent?key=${apiKey}`;
    const response = await fetch(restUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          parts: [
            { text: prompt },
            { inline_data: { mime_type: 'image/png', data: base64Data } }
          ]
        }]
      })
    });

    const data = await response.json();
    if (data.error) throw new Error(data.error.message);

    const text = data.candidates[0].content.parts[0].text.trim();
    const cleanJson = text.replace(/```json/g, '').replace(/```/g, '').trim();

    return res.status(200).json({ success: true, analysis: JSON.parse(cleanJson) });

  } catch (error) {
    console.error('Gemini API Error:', error);
    return res.status(500).json({ error: error.message });
  }
}