import fs from "node:fs";
import path from "node:path";
import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from "aws-cdk-lib";
import * as acm from "aws-cdk-lib/aws-certificatemanager";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import * as origins from "aws-cdk-lib/aws-cloudfront-origins";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as s3deploy from "aws-cdk-lib/aws-s3-deployment";
import type { Construct } from "constructs";

export type WebStackProps = StackProps & {
  /** The site's address, e.g. `maple.example`. `www.` in front of it redirects to it. */
  domain: string;
  /** An issued certificate for `domain` and `www.<domain>`, in us-east-1 (CloudFront reads certificates only there). */
  certificateArn: string;
  /** The built site: `apps/web/dist/client`. */
  siteDir: string;
  /** Brotli copies of the site's `*.wasm` files, as `apps/web`'s build leaves them: `apps/web/dist/client-br`. */
  wasmDir: string;
};

/** The page TanStack Start's SPA mode builds; the app's router takes over from there. */
const SHELL = "/_shell.html";

/**
 * Runs on every request, before the cache. Sends any other host (`www`) to the domain with the path and query it came with,
 * and serves the shell for page addresses. The query is `rawQueryString()` (runtime 2.0), which is unaltered: an app
 * refuses an answer whose `state` changed on the way. A missing file (a last segment with a dot) stays an error instead of answering with HTML.
 */
export function viewerRequestCode(domain: string): string {
  return `
function handler(event) {
  var request = event.request;
  if (request.headers.host.value !== ${JSON.stringify(domain)}) {
    var query = request.rawQueryString(); // undefined when the address has no "?"
    return {
      statusCode: 301,
      statusDescription: "Moved Permanently",
      headers: { location: { value: ${JSON.stringify(`https://${domain}`)} + request.uri + (query === undefined ? "" : "?" + query) } },
    };
  }
  if (request.uri.split("/").pop().indexOf(".") === -1) request.uri = ${JSON.stringify(SHELL)};
  return request;
}
`.trim();
}

/** The web app's static files: a private bucket behind CloudFront. The DNS records are made by hand, at the domain's DNS host. */
export class WebStack extends Stack {
  constructor(scope: Construct, id: string, props: WebStackProps) {
    if (!/^arn:aws:acm:us-east-1:\d{12}:certificate\/[\w-]+$/.test(props.certificateArn)) {
      throw new Error(`webCertificateArn must be a certificate in us-east-1, got "${props.certificateArn}"`);
    }
    super(scope, id, props);
    // Better to fail here than to deploy a site that cannot load its wasm.
    if (!fs.existsSync(props.wasmDir)) {
      throw new Error(`${props.wasmDir} is missing: build the web app first (npm run build -w @maple/web, which runs scripts/compress-wasm.mjs)`);
    }
    // `Assets` drops every raw wasm, so one without its compressed copy would silently go missing from the site.
    const siteAssets = path.join(props.siteDir, "assets");
    if (fs.existsSync(siteAssets)) {
      for (const name of fs.readdirSync(siteAssets).filter((file) => file.endsWith(".wasm"))) {
        if (!fs.existsSync(path.join(props.wasmDir, "assets", name))) {
          throw new Error(`${name} has no compressed copy in ${props.wasmDir}/assets: build the web app with npm run build -w @maple/web`);
        }
      }
    }

    // Holds only build output, so it goes with the stack.
    const bucket = new s3.Bucket(this, "Site", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    const distribution = new cloudfront.Distribution(this, "Distribution", {
      domainNames: [props.domain, `www.${props.domain}`],
      certificate: acm.Certificate.fromCertificateArn(this, "Certificate", props.certificateArn),
      minimumProtocolVersion: cloudfront.SecurityPolicyProtocol.TLS_V1_2_2021,
      httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
      priceClass: cloudfront.PriceClass.PRICE_CLASS_100,
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(bucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
        responseHeadersPolicy: cloudfront.ResponseHeadersPolicy.SECURITY_HEADERS,
        functionAssociations: [
          {
            eventType: cloudfront.FunctionEventType.VIEWER_REQUEST,
            function: new cloudfront.Function(this, "ViewerRequest", {
              runtime: cloudfront.FunctionRuntime.JS_2_0,
              code: cloudfront.FunctionCode.fromInline(viewerRequestCode(props.domain)),
            }),
          },
        ],
      },
    });

    // Asset names carry a content hash. Old ones stay, so a tab opened before a release can still load its chunks.
    const assets = new s3deploy.BucketDeployment(this, "Assets", {
      sources: [s3deploy.Source.asset(props.siteDir, { exclude: ["*", "!assets", "!assets/**", "*.wasm"] })],
      destinationBucket: bucket,
      prune: false,
      cacheControl: [s3deploy.CacheControl.fromString("public, max-age=31536000, immutable")],
    });
    // The wasm, compressed by the build: CloudFront compresses only files up to 10 MB, and DuckDB's is 36 MB.
    const wasm = new s3deploy.BucketDeployment(this, "Wasm", {
      sources: [s3deploy.Source.asset(props.wasmDir)],
      destinationBucket: bucket,
      prune: false,
      cacheControl: [s3deploy.CacheControl.fromString("public, max-age=31536000, immutable")],
      contentEncoding: "br",
      contentType: "application/wasm",
    });
    // Everything else, after the assets it names.
    const pages = new s3deploy.BucketDeployment(this, "Pages", {
      sources: [s3deploy.Source.asset(props.siteDir, { exclude: ["assets", "assets/**"] })],
      destinationBucket: bucket,
      prune: false,
      cacheControl: [s3deploy.CacheControl.maxAge(Duration.seconds(0)), s3deploy.CacheControl.mustRevalidate()],
      distribution,
      distributionPaths: ["/*"],
    });
    pages.node.addDependency(assets);
    pages.node.addDependency(wasm);

    // What the domain's ALIAS record, and www's CNAME, point at.
    new CfnOutput(this, "DistributionDomainName", { value: distribution.distributionDomainName });
  }
}
