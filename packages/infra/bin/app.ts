import { App } from "aws-cdk-lib";
import { addStacks } from "../lib/app.js";

const app = new App();
addStacks(app);
