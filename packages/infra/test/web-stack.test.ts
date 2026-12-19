import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { App } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { describe, expect, it } from "vitest";
import { addStacks } from "../lib/app.js";
import { viewerRequestCode, WebStack } from "../lib/web-stack.js";

const env = { account: "000000000000", region: "us-east-2" };
const certificateArn = "arn:aws:acm:us-east-1:000000000000:certificate/11111111-2222-3333-4444-555555555555";
const siteDir = fs.mkdtempSync(path.join(os.tmpdir(), "maple-site-"));
fs.mkdirSync(path.join(siteDir, "assets"));
fs.writeFileSync(path.join(siteDir, "_shell.html"), "<html></html>");
fs.writeFileSync(path.join(siteDir, "assets/app-abc.js"), "1");

// The Brotli copies of the wasm files, as `apps/web`'s build leaves them.
const wasmDir = fs.mkdtempSync(path.join(os.tmpdir(), "maple-wasm-"));
fs.mkdirSync(path.join(wasmDir, "assets"));
fs.writeFileSync(path.join(wasmDir, "assets/duck-abc.wasm"), "br");
// The Assets deployment must leave this out, whatever the site folder holds.
fs.writeFileSync(path.join(siteDir, "assets/duck-abc.wasm"), "raw");

const app = new App();
const template = Template.fromStack(new WebStack(app, "TestWeb", { env, domain: "maple.example", certificateArn, siteDir, wasmDir }));
const assembly = app.synth();

describe("WebStack", () => {
  it("keeps the bucket private", () => {
    template.hasResourceProperties("AWS::S3::Bucket", {
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
    });
    template.resourceCountIs("AWS::CloudFront::OriginAccessControl", 1);
  });

  it("serves the domain and www over HTTPS with the given certificate", () => {
    template.hasResourceProperties("AWS::CloudFront::Distribution", {
      DistributionConfig: {
        Aliases: ["maple.example", "www.maple.example"],
        ViewerCertificate: { AcmCertificateArn: certificateArn, MinimumProtocolVersion: "TLSv1.2_2021" },
        DefaultCacheBehavior: {
          ViewerProtocolPolicy: "redirect-to-https",
          FunctionAssociations: [Match.objectLike({ EventType: "viewer-request" })],
        },
      },
    });
  });

  it("sends the security headers with every page, so another site can't frame the app", () => {
    template.hasResourceProperties("AWS::CloudFront::Distribution", {
      DistributionConfig: {
        // AWS's managed SecurityHeadersPolicy, which includes X-Frame-Options: SAMEORIGIN.
        DefaultCacheBehavior: Match.objectLike({ ResponseHeadersPolicyId: "67f7725c-6f97-4210-82d7-5512b31e9d03" }),
        CacheBehaviors: Match.absent(),
      },
    });
  });

  it("uploads hashed assets to cache for good, and pages to check every time", () => {
    const uploads = Object.values(template.findResources("Custom::CDKBucketDeployment")).map((r) => r.Properties);
    const files = (upload: (typeof uploads)[number]) =>
      fs.readdirSync(path.join(assembly.directory, `asset.${upload.SourceObjectKeys[0].replace(".zip", "")}`), { recursive: true });
    const cache = (upload: (typeof uploads)[number]) => upload.SystemMetadata["cache-control"];
    expect(uploads).toHaveLength(3);
    const immutable = uploads.filter((u) => cache(u).includes("immutable"));
    expect(immutable).toHaveLength(2);
    const wasm = immutable.find((u) => u.SystemMetadata["content-encoding"])!;
    const assets = immutable.find((u) => u !== wasm)!;
    const pages = uploads.find((u) => !immutable.includes(u))!;
    expect(files(assets).sort()).toEqual(["assets", path.join("assets", "app-abc.js")]);
    expect(files(wasm).sort()).toEqual(["assets", path.join("assets", "duck-abc.wasm")]);
    expect(wasm.SystemMetadata).toMatchObject({ "content-encoding": "br", "content-type": "application/wasm" });
    expect(wasm.Prune).toBe(false);
    expect(assets.SystemMetadata["content-encoding"]).toBeUndefined();
    expect(files(pages)).toEqual(["_shell.html"]);
    expect(cache(pages)).toBe("max-age=0, must-revalidate");
    expect(assets.Prune).toBe(false);
    expect(pages.Prune).toBe(false);
    expect(pages.DistributionPaths).toEqual(["/*"]);
  });

  it("refuses a certificate outside us-east-1", () => {
    const wrong = certificateArn.replace("us-east-1", "us-east-2");
    expect(() => new WebStack(new App(), "Bad", { env, domain: "maple.example", certificateArn: wrong, siteDir, wasmDir })).toThrow(/us-east-1/);
  });

  it("refuses a site wasm that has no compressed copy, and names it", () => {
    const site = fs.mkdtempSync(path.join(os.tmpdir(), "maple-site-"));
    fs.mkdirSync(path.join(site, "assets"));
    fs.writeFileSync(path.join(site, "assets/lonely-abc.wasm"), "raw");
    const make = (dir: string) => () => new WebStack(new App(), "Lonely", { env, domain: "maple.example", certificateArn, siteDir: site, wasmDir: dir });
    // A folder of its own: the other tests expect just their file in the shared one.
    const compressed = fs.mkdtempSync(path.join(os.tmpdir(), "maple-wasm-"));
    fs.mkdirSync(path.join(compressed, "assets"));
    expect(make(compressed)).toThrow(/lonely-abc\.wasm.*npm run build -w @maple\/web/);
    fs.writeFileSync(path.join(compressed, "assets/lonely-abc.wasm"), "br");
    expect(make(compressed)).not.toThrow();
  });

  it("synthesizes a site with no wasm and no assets folder", () => {
    const site = fs.mkdtempSync(path.join(os.tmpdir(), "maple-site-"));
    fs.writeFileSync(path.join(site, "_shell.html"), "<html></html>");
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), "maple-wasm-"));
    expect(() => new WebStack(new App(), "Bare", { env, domain: "maple.example", certificateArn, siteDir: site, wasmDir: empty })).not.toThrow();
  });

  it("refuses to synthesize without the compressed files, instead of deploying a site without its wasm", () => {
    const missing = path.join(siteDir, "no-such-folder");
    expect(() => new WebStack(new App(), "Missing", { env, domain: "maple.example", certificateArn, siteDir, wasmDir: missing })).toThrow(
      /compress-wasm/,
    );
  });
});

describe("the viewer request function", () => {
  const handler = new Function(`${viewerRequestCode("maple.example")}; return handler;`)();
  /** `query` is what CloudFront's `rawQueryString()` gives: undefined with no `?` in the address. */
  const run = (uri: string, host = "maple.example", query?: string) =>
    handler({ request: { uri, headers: { host: { value: host } }, rawQueryString: () => query } });

  it.each(["/", "/team", "/automations/new", "/team/"])("serves the shell for %s", (uri) => {
    expect(run(uri).uri).toBe("/_shell.html");
  });
  it("leaves files alone", () => {
    expect(run("/assets/app-abc.js").uri).toBe("/assets/app-abc.js");
  });
  it("redirects www to the domain, keeping the path", () => {
    const response = run("/team", "www.maple.example");
    expect(response.statusCode).toBe(301);
    expect(response.headers.location.value).toBe("https://maple.example/team");
  });
  it.each([
    ["an app's request", "response_type=code&client_id=abc&redirect_uri=http%3A%2F%2Flocalhost%3A8976%2Fcb&state=a%2Bb%2Fc%3D%3D%20%26+1e3"],
    ["a repeated key, in its order", "a=1&b=2&a=3"],
    ["an empty value, and a key with none", "state=&flag&x=1"],
    ["nothing after the question mark", ""],
    ["text that looks like another address", "@evil.example//evil.example?x=https://evil.example"],
  ])("keeps the query as it was sent when it redirects www: %s", (_name, query) => {
    const { location } = run("/connect", "www.maple.example", query).headers;
    expect(location.value).toBe(`https://maple.example/connect?${query}`);
    expect(new URL(location.value).host).toBe("maple.example");
  });
  it("is on the runtime that has rawQueryString()", () => {
    template.hasResourceProperties("AWS::CloudFront::Function", { FunctionConfig: { Runtime: "cloudfront-js-2.0" } });
  });
});

describe("addStacks", () => {
  const stacks = (context: Record<string, string>) => {
    const app = new App({ context: { "aws:cdk:bundling-stacks": [], ...context } });
    addStacks(app);
    return app;
  };
  const ids = (app: App) => app.node.children.map((child) => child.node.id);

  it("adds MapleWeb only with web=on", () => {
    expect(ids(stacks({ webDomain: "maple.example" }))).not.toContain("MapleWeb");
    expect(() => stacks({ web: "on" })).toThrow(/webDomain/);
  });

  it("makes the domain a sign-in URL", () => {
    const identity = stacks({ webDomain: "maple.example" }).node.findChild("MapleIdentity");
    Template.fromStack(identity as never).hasResourceProperties("AWS::Cognito::UserPoolClient", {
      CallbackURLs: ["http://localhost:3000/", "https://maple.example/"],
    });
  });
});
