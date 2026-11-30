import { SarvamAIClient } from "sarvamai";

const apiKey = process.env.SARVAM_API_KEY;
if (!apiKey) {
  console.error("Missing SARVAM_API_KEY in environment.");
  process.exit(1);
}

const client = new SarvamAIClient({ apiSubscriptionKey: apiKey });

const response = await client.chat.completions({
  model: "sarvam-105b",
  messages: [
    {
      role: "user",
      content: "Say hello in English and Telugu in one short sentence.",
    },
  ],
});

console.log(response.choices?.[0]?.message?.content ?? "");
