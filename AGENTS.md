# AGENTS.md — instrucciones para Codex (y otros agentes)

Trabajas junto a Claude Code: **Claude planea, revisa y prueba; tú escribes el
código.** Cada tarea llega como un *encargo* (contexto, archivos, qué hacer,
pruebas y formato de entrega).

## Reglas
- Lee el encargo completo. Si `ritual.md` o `spec.md` no existen en el repo,
  sigue sin ellos (no te detengas a pedirlos).
- Trabaja **solo** en lo pedido y en los archivos indicados.
- **No hagas commit ni push**: Claude revisa y une.
- No toques `.env`, secretos ni credenciales.
- No cambies dependencias (`Cargo.toml`, `package.json`, archivos lock…) salvo
  que el encargo lo permita; si es imprescindible, dilo.
- Cambios de comportamiento con riesgo: detrás de un interruptor **apagado por
  defecto**, con contadores o logs para poder medirlo.
- No cierres ni mates procesos que no lanzaste tú (puede haber una medición o
  una sesión del usuario en marcha).
- Corre las pruebas que pide el encargo y **di qué fallos ya existían** antes
  de tu cambio.
- No afirmes que algo funciona si no lo probaste. Si algo no es seguro, explica
  el caso concreto, no lo implementes y propone una alternativa acotada.
- Código, comentarios y mensajes en inglés (repo público), con el estilo del repo.
- Pruebas: `npm run typecheck` y `npm test`.

## Entrega (formato)
1. Qué cambiaste (archivo:línea) y por qué.
2. Pruebas y build: comando y resultado (pasaron / fallaron / ya fallaban).
3. Interruptores nuevos y su valor por defecto.
4. Riesgos y lo que no pudiste hacer.
