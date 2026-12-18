import { logger } from './logger';
import { validateDraft } from '../schemas/quizValidation';
import { groq } from '../config/groq';

export const generateQuiz = async (topic: string, difficulty: string, numQuestions: number = 5) => {
  const systemPrompt = `You are an expert educator and quiz builder. Your task is to generate a challenging, accurate, and educational quiz based on the user's requested topic and difficulty level.

You MUST respond with ONLY valid JSON — no prose, no markdown, no code blocks.
The JSON must exactly match this structure:

{
  "quiz_title": "string — a catchy title for the quiz",
  "quiz_difficulty": "easy" | "medium" | "hard",
  "time_limit_seconds": 10,
  "points": 100 | 200 | 500 | 1000,
  "questions": [
    {
      "question_text": "string",
      "options": ["string", "string", "string", "string"],
      "correct_option_index": 0 | 1 | 2 | 3
    }
  ]
}

Rules:
- "questions" must contain exactly ${numQuestions} items.
- "options" must contain exactly 4 strings per question.
- "correct_option_index" must be an integer from 0 to 3.
- Do not add any extra fields.
- Do not wrap the JSON in markdown or backticks.`;

  const userPrompt = `Generate a ${numQuestions}-question quiz about "${topic}" at a "${difficulty}" difficulty level.`;

  try {
    const chatCompletion = await groq.chat.completions.create({
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt }
      ],
      model: 'openai/gpt-oss-120b',
      temperature: 0.5,
      response_format: {
        type: 'json_object',
      }
    });

    const responseContent = chatCompletion.choices[0]?.message?.content;
    if (!responseContent) {
      throw new Error('No content returned from Groq API');
    }

    return validateDraft(responseContent, numQuestions, difficulty);
  } catch (error) {
    logger.error('ai_generation_failed', { err: error });
    throw new Error('Failed to generate quiz from AI service');
  }
};
