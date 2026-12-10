let known: { model: string; models: string[] } = { model: "", models: [] };

export function rememberModels(model: string, models: string[]) {
  known = { model, models };
}

function ordered(model: string, models: string[]) {
  return [model, ...models.filter((m) => m !== model)];
}

export function publicModels(model = known.model, models = known.models) {
  return ordered(model, models).map((real, i) => ({ id: i === 0 ? "obsydia-1" : `obsydia-1-${String.fromCharCode(97 + i)}`, real, default: i === 0 }));
}

export function publicModelId(real: string | null | undefined) {
  if (!real) return real ?? null;
  return publicModels().find((m) => m.real === real)?.id ?? "obsydia-1";
}

export function realModelId(requested: string, model: string, models: string[]) {
  const hit = publicModels(model, models).find((m) => m.id === requested.toLowerCase());
  if (hit) return hit.real;
  return models.includes(requested) || requested === model ? requested : null;
}
