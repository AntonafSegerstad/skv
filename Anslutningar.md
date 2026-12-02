# Anslut till Confluence

- **Atlassian MCP:** `https://mcp.atlassian.com/v2/mcp` med transporten Streamable HTTP.
- **Confluence:** `https://vassqaanton.atlassian.net/wiki`.
- **Utrymme:** `SKV`. Börja på [SKV:s startsida](https://vassqaanton.atlassian.net/wiki/spaces/SKV/overview?homepageId=21823664).

## Autentisering

Använd e-postadressen för Atlassian-kontot som äger API-token och har läsbehörighet i SKV-utrymmet. Ange e-postadressen i `ATLASSIAN_EMAIL` och token i `ATLASSIAN_API_TOKEN` lokalt. Workshopledaren tillhandahåller autentiseringsuppgifterna separat. Begränsa token till den läsåtkomst som behövs.

Skicka HTTP-headern `Authorization: Basic <base64(e-post:API-token)>`. Koda hela strängen `e-post:API-token` i UTF-8 innan Base64-kodningen. Spara hela headervärdet, inklusive prefixet `Basic `, i `ATLASSIAN_MCP_AUTH`.

För Codex CLI, lägg till det här i användarens `~/.codex/config.toml`:

```toml
[mcp_servers.atlassian]
url = "https://mcp.atlassian.com/v2/mcp"
env_http_headers = { Authorization = "ATLASSIAN_MCP_AUTH" }
```

Starta CLI:n från terminalen där miljövariabeln finns. För andra CLI-agenter, konfigurera samma URL, transport och HTTP-header i agentens lokala MCP-inställningar.

## Hämta underlaget

Läs SKV:s startsida via MCP. Sök sedan efter publicerade sidor i utrymmet med CQL `space = "SKV" AND type = page`. Hämta hela innehållet för uppdraget och de sidor det hänvisar till. Om MCP-verktygen kräver `cloudId`, välj resursen för `vassqaanton.atlassian.net`. Bekräfta att underlaget kan läsas innan arbetet med uppgiften börjar.
