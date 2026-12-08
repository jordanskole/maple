# REST API Versioning: Strategies and Recommendation

*Research date: 2026-12-06*

## Recommendation

**For a new public or partner-facing REST API, default to a required major version in the URI path:**

```http
GET /v1/customers/42 HTTP/1.1
Host: api.example.com
```

This is primarily an **operability choice**. The version is visible in URLs, access logs, documentation, and support requests, and can be attached to metrics; it works with ordinary browser and command-line testing; and it gives gateways a simple routing boundary. Because the version is part of the target URI, versions also have naturally distinct URI-based cache keys.[^cache]

Use only the major version in the client-facing contract (`v1`, `v2`), evolve compatibly within that major version, and introduce a new major version only for a breaking change. Google's public API guidelines follow this major-version-in-the-REST-path model.[^google]

This is a default, not a universal rule:

- If the platform already has a well-established, required query parameter, consistency usually favors retaining it.
- For controlled service-to-service consumers with mature SDK/gateway tooling and a strong requirement for stable URIs, header versioning is a reasonable choice.
- Do not expose path, query, and header versioning simultaneously unless a migration genuinely requires it; multiple selection mechanisms multiply routing, caching, documentation, and support complexity.

## The three common strategies

The three widely used mechanisms are URI-path, query-parameter, and HTTP-header versioning. They are also the three schemes supported by Azure API Management, although Microsoft does not prescribe one universal winner.[^apim]

### 1. URI-path versioning

```http
GET /v2/customers/42 HTTP/1.1
Host: api.example.com
```

The major version is a path segment, normally near the start of the API path.

**Advantages**

- Maximum visibility: the version survives in copied URLs, bookmarks, logs, traces, and documentation.
- Easy to test with a browser or any HTTP client.
- Straightforward gateway routing and independent deployment or retirement of major versions.
- Different versions have different URIs, reducing the chance of accidental cross-version cache reuse.
- Requiring the segment prevents clients from silently drifting to a newer major version.

**Disadvantages**

- A major release changes the base URI and the URIs of affected resources.
- It can make a new contract look like an entirely new resource rather than a new version of the same conceptual resource.
- Poor implementation discipline can lead to duplicated services or business logic. Versioning the contract does not require forking the whole implementation.
- The URI alone communicates neither compatibility nor support lifetime; a lifecycle policy is still necessary.

### 2. Query-parameter versioning

```http
GET /customers/42?api-version=2 HTTP/1.1
Host: api.example.com
```

The path stays constant and a query parameter selects the contract. The parameter should be required if the goal is to prevent accidental version drift.

**Advantages**

- Keeps the resource path stable and is easy to add to existing endpoints.
- The full request, including its version, remains visible in URLs and convenient for manual testing.
- The query is part of the URI, so normal URI-based caching can distinguish versions.
- Fits platforms that already standardize on a parameter such as `api-version`.

**Disadvantages**

- An API-wide control can be confused with resource-specific options such as filtering and pagination.
- It is less visually prominent than a path segment and generally less clean for coarse-grained gateway routing.
- An optional parameter with an implicit `latest` default can change client behavior without a client release.
- Clients that construct URLs carelessly may omit the parameter.
- Cache behavior still needs verification: a CDN, gateway, or application cache may be configured to ignore, normalize, or selectively include query parameters.

A stable path does **not** mean a completely stable URI: the query component is also part of the URI.[^http]

### 3. HTTP-header versioning

```http
GET /customers/42 HTTP/1.1
Host: api.example.com
Api-Version: 2
```

A custom request header selects the contract. A related variant uses content negotiation with a versioned media type:

```http
GET /customers/42 HTTP/1.1
Host: api.example.com
Accept: application/vnd.example.v2+json
```

GitHub uses an `X-GitHub-Api-Version` request header and recommends that clients always specify a version.[^github] Stripe uses the `Stripe-Version` header, with account-level defaulting also available.[^stripe]

**Advantages**

- Keeps the resource URI stable and avoids overloading the path or query with API-wide metadata.
- Works well when a shared SDK, gateway, or service platform reliably supplies and records the version.
- Media-type versioning can express representation selection through standard HTTP content negotiation.
- Allows version selection without changing resource links.

**Disadvantages**

- The version is absent from the address bar and may be absent from default access logs, making casual inspection and support harder.
- Testing requires header-aware tooling.
- Clients, proxies, and gateways must preserve the header; an implicit default can conceal which version is actually running.
- Because different versions share a URI, caches need correct variant handling. Typically this means an appropriate response `Vary` field (for example, `Vary: Api-Version` or `Vary: Accept`) and/or explicit cache-key configuration. `Vary` tells caches which request header fields influenced representation selection.[^vary]
- Custom headers are less self-describing than URIs; vendor media types add media-type design, parsing, and documentation complexity.

Header versioning does not inherently make a response uncacheable, but it makes correct cache configuration more important.

## Side-by-side comparison

| Criterion | URI path | Query parameter | Request header |
|---|---|---|---|
| Example | `/v2/customers/42` | `/customers/42?api-version=2` | `Api-Version: 2` |
| Visibility while debugging | Excellent; visible in the path | Good; visible in the full URL | Fair; requires headers or enriched logs |
| Stable resource path | No | Yes | Yes |
| Gateway routing | Simple and explicit | Moderate; depends on query routing | Moderate; depends on header propagation |
| Cache separation | Strong; distinct target URI | Usually straightforward, but verify full-query cache keys | Requires correct `Vary` and/or cache-key handling |
| Browser/manual testing | Easiest | Easy | Requires header-aware tooling |
| Risk of accidental version drift | Low when the segment is required | Present if the parameter is optional or defaults to latest | Present if the header is optional or defaults to latest |
| Best fit | Broadly consumed APIs and independent consumers | Platforms with an existing query convention | Controlled clients with centralized tooling or a firm stable-URI requirement |

## Recommended policy

1. **Require an explicit major version.** Do not silently map an unversioned URI to the newest major version. Keep minor and patch releases backward-compatible and outside the client-facing routing contract.
2. **Define compatibility before defining versions.** Document which changes are additive, how clients must tolerate unknown response fields, and how defaults, validation, enums, and error formats evolve. Renaming or removing fields, changing types or semantics, adding required inputs, and tightening validation commonly require a new major version.
3. **Version the contract, not the entire codebase.** Use gateway routing, adapters, or shared domain logic to support old and new contracts without copying the whole service.
4. **Publish lifecycle information.** Provide an OpenAPI description and changelog per supported major version, migration guidance, and a deprecation/sunset policy. Monitor usage by version before retiring one, and include the selected version in logs and metrics regardless of mechanism.
5. **Choose one mechanism per API.** Follow an established organizational standard when one exists rather than forcing consumers to support several conventions.

This recommendation favors operational clarity over the goal of keeping resource URIs unchanged. That goal is legitimate: Zalando's guidelines, for example, prefer compatible extensions and recommend media-type versioning when versioning is unavoidable.[^zalando] The path-based recommendation is therefore a pragmatic default for broad consumption, not a claim that other approaches are invalid or non-RESTful.

## Sources

[^apim]: Microsoft, [Versions in Azure API Management](https://learn.microsoft.com/en-us/azure/api-management/api-management-versions).
[^google]: Google API Improvement Proposals, [AIP-185: API Versioning](https://google.aip.dev/185).
[^github]: GitHub Docs, [API Versions](https://docs.github.com/en/rest/about-the-rest-api/api-versions).
[^stripe]: Stripe Docs, [API versioning](https://docs.stripe.com/api-versions).
[^http]: IETF, [RFC 9110: HTTP Semantics — Target Resource](https://www.rfc-editor.org/rfc/rfc9110.html#name-target-resource). The query component is part of the target URI.
[^cache]: IETF, [RFC 9111: HTTP Caching — Calculating the Cache Key](https://www.rfc-editor.org/rfc/rfc9111.html#section-4). The primary cache key contains, at minimum, the request method and target URI.
[^vary]: IETF, [RFC 9110: HTTP Semantics — Vary](https://www.rfc-editor.org/rfc/rfc9110.html#field.vary).
[^zalando]: Zalando, [RESTful API Guidelines — Compatibility](https://github.com/zalando/restful-api-guidelines/blob/main/chapters/compatibility.adoc).