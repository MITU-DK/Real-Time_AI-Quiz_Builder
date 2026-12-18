import { logger } from '../services/logger';
import Groq from 'groq-sdk';
import dotenv from 'dotenv';

dotenv.config();

const apiKey = process.env.GROQ_API_KEY;

if (!apiKey) {
  logger.warn('groq_api_key_missing');
}

export const groq = new Groq({
  apiKey: apiKey || '',
});
