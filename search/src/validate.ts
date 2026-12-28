/**
 * Validação de entrada da rota `GET /search?q=&limit=`.
 */
export type ValidateResult<T> =
  | { ok: true; value: T }
  | { ok: false; message: string };

const CONTROL_CHARS = /[\u0000-\u001f\u007f]/g;

/** `q`: 1 a 200 caracteres; remove caracteres de controle e faz trim. */
export function validateQuery(raw: unknown): ValidateResult<string> {
  if (typeof raw !== "string") {
    return { ok: false, message: "Parâmetro 'q' é obrigatório." };
  }
  const q = raw.replace(CONTROL_CHARS, "").trim();
  if (q.length < 1) return { ok: false, message: "Parâmetro 'q' é obrigatório." };
  if (q.length > 200) {
    return { ok: false, message: "Parâmetro 'q' deve ter no máximo 200 caracteres." };
  }
  return { ok: true, value: q };
}

/** `limit`: inteiro de 1 a 20; ausente → `fallback`. */
export function validateLimit(raw: unknown, fallback = 8): ValidateResult<number> {
  if (raw == null || raw === "") return { ok: true, value: fallback };
  const n = Number(raw);
  if (!Number.isInteger(n)) {
    return { ok: false, message: "Parâmetro 'limit' deve ser um inteiro." };
  }
  if (n < 1 || n > 20) {
    return { ok: false, message: "Parâmetro 'limit' deve estar entre 1 e 20." };
  }
  return { ok: true, value: n };
}
