import {
  ConflictException,
  CreateScheduleCommand,
  DeleteScheduleCommand,
  ResourceNotFoundException,
  SchedulerClient,
  UpdateScheduleCommand,
} from "@aws-sdk/client-scheduler";
import { DAYS, type ScheduleSettings } from "@maple/library";
import { mockClient } from "aws-sdk-client-mock";
import { beforeEach, describe, expect, it } from "vitest";
import { awsSchedules, scheduleExpression } from "./schedules.js";

const settings: ScheduleSettings = { time: "08:05", days: ["mon", "sat"], timeZone: "America/Chicago" };
const id = "0190a000-0000-7000-8000-000000000001";

describe("scheduleExpression", () => {
  it("is a cron expression for the chosen days", () => {
    expect(scheduleExpression(settings)).toBe("cron(5 8 ? * MON,SAT *)");
    expect(scheduleExpression({ ...settings, days: [...DAYS] })).toBe("cron(5 8 ? * * *)");
  });
});

describe("awsSchedules", () => {
  const scheduler = mockClient(SchedulerClient);
  const schedules = awsSchedules(new SchedulerClient({}), { group: "g", targetArn: "arn:starter", roleArn: "arn:role" });
  const meta = { $metadata: {}, message: "no", Message: "no" };
  const expected = {
    Name: id,
    GroupName: "g",
    ScheduleExpression: "cron(5 8 ? * MON,SAT *)",
    ScheduleExpressionTimezone: "America/Chicago",
    FlexibleTimeWindow: { Mode: "OFF" },
    Target: {
      Arn: "arn:starter",
      RoleArn: "arn:role",
      Input: `{"automationId":"${id}","scheduledAt":"<aws.scheduler.scheduled-time>"}`,
      RetryPolicy: { MaximumEventAgeInSeconds: 3600 },
    },
  };
  beforeEach(() => scheduler.reset());

  it("creates a schedule named after the automation", async () => {
    scheduler.on(CreateScheduleCommand).resolves({});
    await schedules.putSchedule(id, settings);
    expect(scheduler.commandCalls(CreateScheduleCommand)[0]!.args[0].input).toEqual(expected);
    expect(scheduler.commandCalls(UpdateScheduleCommand)).toHaveLength(0);
  });

  it("updates one that is already there", async () => {
    scheduler.on(CreateScheduleCommand).rejects(new ConflictException(meta)).on(UpdateScheduleCommand).resolves({});
    await schedules.putSchedule(id, settings);
    expect(scheduler.commandCalls(UpdateScheduleCommand)[0]!.args[0].input).toEqual(expected);
  });

  it("passes on any other refusal", async () => {
    scheduler.on(CreateScheduleCommand).rejects(new Error("AccessDenied"));
    await expect(schedules.putSchedule(id, settings)).rejects.toThrow("AccessDenied");
  });

  it("deletes a schedule, and doesn't mind if there is none", async () => {
    scheduler.on(DeleteScheduleCommand).resolves({});
    await schedules.deleteSchedule(id);
    expect(scheduler.commandCalls(DeleteScheduleCommand)[0]!.args[0].input).toEqual({ Name: id, GroupName: "g" });
    scheduler.on(DeleteScheduleCommand).rejects(new ResourceNotFoundException(meta));
    await expect(schedules.deleteSchedule(id)).resolves.toBeUndefined();
    scheduler.on(DeleteScheduleCommand).rejects(new Error("AccessDenied"));
    await expect(schedules.deleteSchedule(id)).rejects.toThrow("AccessDenied");
  });
});
