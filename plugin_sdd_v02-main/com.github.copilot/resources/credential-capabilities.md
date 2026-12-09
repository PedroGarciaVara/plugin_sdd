# Credenciales del Agent Plugin

El Agent Plugin no tiene acceso implícito a `SecretStorage`, a la extensión de
VS Code ni a credenciales de red. No se debe inventar una API del host ni
resolver referencias localmente.

## Contrato del host

Cuando el host oficial lo soporte, puede proporcionar **únicamente metadatos** de
una referencia opaca:

```json
{
  "reference": "hostref://synthetic-analytics-01",
  "service": "analytics-api",
  "operations": ["read"],
  "scope": "project:demo",
  "expiresAt": "2099-01-01T00:00:00Z"
}
```

La referencia debe ser autorizada por el host y no contiene el secreto. El
contrato no define cómo se resuelve, transporta o revoca el secreto.

Si el host no declara una referencia válida, el coordinador y los subagentes
continúan en modo sin credenciales y emiten solo un diagnóstico no sensible.
Deben rechazar operaciones fuera de `service`, `operations`, `scope` o
`expiresAt`, y no deben registrar, copiar, pedir ni mostrar secretos.

La validación local reutilizable está en
`src/credentials/agentPluginCredentialContract.ts`; valida metadatos sintéticos
pero no crea un almacén, no accede a `SecretStorage` y no hace red.
