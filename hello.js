import { SarvamAIClient } from "sarvamai";

const apiKey = process.env.SARVAM_API_KEY;
if (!apiKey) throw new Error("Set SARVAM_API_KEY in .env");

const client = new SarvamAIClient({ apiSubscriptionKey: apiKey });

const response = await client.chat.completions({
  model: "sarvam-105b-conversations",
  messages: [
    {
      role: "user",
      content: "Ask my grandmother one warm question about her childhood, in simple Hindi.",
    },
  ],
  max_tokens: 200,
});

console.log(response.choices[0].message.content);
