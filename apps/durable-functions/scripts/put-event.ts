import { S3Client } from "@aws-sdk/client-s3";
import { createS3EventStore } from "../src/events/s3-store.js";
import { makeEvent, TEST_HOUSEHOLD_ID } from "../test/fixtures.js";
import { arg, REGION } from "./env.js";
import { stackOutputs } from "./stack-outputs.js";

/** Write one Maple.Test.Triggered event to the deployed events bucket, standing in for a box. */
const { EventsBucketName } = await stackOutputs();
const event = makeEvent({ householdId: arg("household") ?? TEST_HOUSEHOLD_ID, payload: { note: arg("note") ?? "from event:put" } });
await createS3EventStore(new S3Client({ region: REGION }), EventsBucketName).put(event);
console.log(`Put event ${event.id} for household ${event.householdId}.`);
