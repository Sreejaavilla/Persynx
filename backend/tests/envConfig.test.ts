import { describe, expect, it } from 'vitest';
import { parseEnv } from '../src/config/env.js';

const BASE_VALID_ENV = {
  DATABASE_URL: 'postgresql://persynx_test.invalid/persynx_test?schema=public',
  JWT_SECRET: 'a-very-secure-test-secret-that-is-32-chars',
};

describe('Backend environment configuration (env.ts)', () => {
  it('boots cleanly without any LLM_* variables configured', () => {
    const parsed = parseEnv({ ...BASE_VALID_ENV });

    expect(parsed.DATABASE_URL).toBe(BASE_VALID_ENV.DATABASE_URL);
    expect(parsed.LLM_MODEL).toBeUndefined();
    expect(parsed.LLM_API_KEY).toBeUndefined();
    expect(parsed.LLM_BASE_URL).toBeUndefined();
    expect(parsed.LLM_JSON_MODE).toBe(true);
  });

  it('treats empty or whitespace-only optional LLM_* strings as unset defaults', () => {
    const parsed = parseEnv({
      ...BASE_VALID_ENV,
      LLM_MODEL: '   ',
      LLM_API_KEY: '',
      LLM_BASE_URL: '  ',
      LLM_JSON_MODE: '',
    });

    expect(parsed.LLM_MODEL).toBeUndefined();
    expect(parsed.LLM_API_KEY).toBeUndefined();
    expect(parsed.LLM_BASE_URL).toBeUndefined();
    expect(parsed.LLM_JSON_MODE).toBe(true);
  });

  it('accepts valid optional LLM_MODEL, LLM_API_KEY, LLM_BASE_URL, and LLM_JSON_MODE values', () => {
    const parsed = parseEnv({
      ...BASE_VALID_ENV,
      LLM_MODEL: 'gemini-2.5-flash',
      LLM_API_KEY: 'placeholder-test-token',
      LLM_BASE_URL: 'https://generativelanguage.googleapis.com/v1beta/openai/',
      LLM_JSON_MODE: 'false',
    });

    expect(parsed.LLM_MODEL).toBe('gemini-2.5-flash');
    expect(parsed.LLM_API_KEY).toBe('placeholder-test-token');
    expect(parsed.LLM_BASE_URL).toBe(
      'https://generativelanguage.googleapis.com/v1beta/openai/'
    );
    expect(parsed.LLM_JSON_MODE).toBe(false);
  });

  it('rejects malformed LLM_BASE_URL or invalid LLM_JSON_MODE', () => {
    expect(() =>
      parseEnv({
        ...BASE_VALID_ENV,
        LLM_BASE_URL: 'ftp://invalid.example.com',
      })
    ).toThrow(/LLM_BASE_URL/);

    expect(() =>
      parseEnv({
        ...BASE_VALID_ENV,
        LLM_JSON_MODE: 'sometimes',
      })
    ).toThrow(/LLM_JSON_MODE/);
  });
});
