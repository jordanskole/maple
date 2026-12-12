import {
  ConflictException,
  CreateScheduleCommand,
  DeleteScheduleCommand,
  ResourceNotFoundException,
  SchedulerClient,
  UpdateScheduleCommand,
  type CreateScheduleCommandInput,
  type SchedulerClientConfig,
} from "@aws-sdk/client-scheduler";
import { DAYS, type ScheduleSettings } from "@maple/library";
import type { AutomationDeps } from "./automations.js";

/** EventBridge Scheduler's cron: minute, hour, day of month, month, day of week, year. */
export function scheduleExpression({ time, days }: ScheduleSettings): string {
  const [hour, minute] = time.split(":").map(Number);
  const weekdays = days.length === DAYS.length ? "*" : days.map((day) => day.toUpperCase()).join(",");
  return `cron(${minute} ${hour} ? * ${weekdays} *)`;
}

/** Gives up on a call after two tries of 2 seconds each: the automation's row is locked meanwhile. */
export function schedulerClient(config: SchedulerClientConfig = {}): SchedulerClient {
  return new SchedulerClient({ maxAttempts: 2, requestHandler: { requestTimeout: 2000, throwOnRequestTimeout: true }, ...config });
}

/** One schedule per automation, named by its id, that calls the starter. */
export function awsSchedules(
  client: SchedulerClient,
  { group, targetArn, roleArn }: { group: string; targetArn: string; roleArn: string },
): Pick<AutomationDeps, "putSchedule" | "deleteSchedule"> {
  return {
    async putSchedule(automationId, settings) {
      const input: CreateScheduleCommandInput = {
        Name: automationId,
        GroupName: group,
        ScheduleExpression: scheduleExpression(settings),
        ScheduleExpressionTimezone: settings.timeZone,
        FlexibleTimeWindow: { Mode: "OFF" },
        Target: {
          Arn: targetArn,
          RoleArn: roleArn,
          // Scheduler fills in the time.
          Input: JSON.stringify({ automationId, scheduledAt: "<aws.scheduler.scheduled-time>" }),
          // Give up after an hour: a morning forecast at 3 pm is no use.
          RetryPolicy: { MaximumEventAgeInSeconds: 3600 },
        },
      };
      try {
        await client.send(new CreateScheduleCommand(input));
      } catch (error) {
        if (!(error instanceof ConflictException)) throw error;
        await client.send(new UpdateScheduleCommand(input));
      }
    },
    async deleteSchedule(automationId) {
      try {
        await client.send(new DeleteScheduleCommand({ Name: automationId, GroupName: group }));
      } catch (error) {
        if (!(error instanceof ResourceNotFoundException)) throw error;
      }
    },
  };
}
