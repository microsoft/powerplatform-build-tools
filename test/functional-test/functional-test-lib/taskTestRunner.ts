import * as cp from 'child_process';
import { readJsonSync } from 'fs-extra';
import path = require('path');
import process = require('process');
import * as Debug from 'debug';
import { taskLocationsFile } from './taskTestBuilder';
const debug = Debug('taskTest:runner');
const logStdout = Debug('taskTest:runner:stdout');

Debug.formatters.h = (message) => {
  return `<+><+><+> ${message} <+><+><+>`;
}

export interface TaskInfo {
  name: string;
  path: string;
  inputVariables?: inputVariableDefinition[];
  winOnly?: boolean;
}

export interface TaskResult {
  processResult: cp.SpawnSyncReturns<string>;
  outputEnvironmentVariable?: inputVariableDefinition;
}

export interface inputVariableDefinition {
  name: string;
  value: string;
}

export class TaskRunner {
  private taskResult: cp.SpawnSyncReturns<string> | undefined = undefined;
  taskInfo: TaskInfo;
  taskDirectory: string;

  constructor(taskInfo: TaskInfo, taskDirectory: string) {
    this.taskInfo = taskInfo;
    this.taskDirectory = taskDirectory;
  }

  runTask(): TaskResult {
    debug('%h', `Running task: ${this.taskInfo.name}...`);
    const taskPath = this.resolveInstalledTaskPath();

    if (this.taskInfo.inputVariables)
      this.setInputVariables(this.taskInfo.inputVariables);

    debug(`Executing task from path: ${taskPath}`);
    this.taskResult = cp.spawnSync('node', [taskPath], { encoding: 'utf-8', cwd: this.taskDirectory, env: this.taskEnvironment(taskPath) });
    //console.debug(this.taskResult.stdout);
    this.validateTaskRun();
    const envVar = this.setOutputEnvironmentVariables();

    logStdout(this.taskResult.stdout);
    debug(`Task: ${this.taskInfo.name} completed successfully.`);

    return { processResult: this.taskResult, outputEnvironmentVariable: envVar };
  }

  private resolveInstalledTaskPath(): string {
    const locations = readJsonSync(path.join(this.taskDirectory, taskLocationsFile));
    const taskPath = locations[this.taskInfo.path];
    if (!taskPath) {
      throw new Error(`Task ${this.taskInfo.path} is missing from ${taskLocationsFile}`);
    }
    return taskPath;
  }

  // Like the agent, pass each input's task.json default unless the test sets that input.
  private taskEnvironment(taskPath: string): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = { ...process.env };
    const definedVariables = Object.keys(env).map(name => name.toUpperCase());
    const inputs: { name: string, defaultValue?: unknown }[] = readJsonSync(path.join(taskPath, 'task.json')).inputs ?? [];
    for (const input of inputs) {
      const variable = `INPUT_${input.name.replace(/\./g, '_').replace(/ /g, '_').toUpperCase()}`;
      if (input.defaultValue !== undefined && definedVariables.indexOf(variable) < 0) {
        env[variable] = String(input.defaultValue);
      }
    }
    return env;
  }

  private setInputVariables(inputVariables: inputVariableDefinition[]): void {
    if (!inputVariables) return;
    debug('Setting input variables: %O', inputVariables);
    inputVariables.forEach(inputVariable => {
      process.env[`INPUT_${inputVariable.name}`] = inputVariable.value;
    });
  }

  private validateTaskRun() {
    if (!this.taskResult) return;

    if (this.taskResult.status != 0) {
      throw new Error(`Failed to run task: ${this.taskInfo.name}; stderr: ${this.taskResult.stderr}`);
    }

    const failures = findTaskFailures(`${this.taskResult.stdout}\n${this.taskResult.stderr}`);
    if (failures.length > 0) {
      throw new Error(`tasks functional test failed at: ${this.taskInfo.name} (loaded from: ${this.taskInfo.path}): ${failures.join(' | ')}\nstdout: ${this.taskResult.stdout}`);
    }
  }

  private setOutputEnvironmentVariables(): inputVariableDefinition | undefined {
    if (!this.taskResult) return;
    const setVars = this.extractSetVars(this.taskResult.stdout);
    if (setVars[1]) {
      const envVar: inputVariableDefinition = { name: setVars[1].split(';')[0], value: setVars[2] };
      debug('Setting output environment variable: %O', envVar);
      process.env[envVar.name] = envVar.value;
    }
  }

  private extractSetVars(stdout: string): string[] {
    const regex = /^##vso\[task\.setvariable\s+variable=(\S+);\](.+$)/m;

    const matches = stdout.match(regex);
    return matches || [];
  }
}

/**
 * A failed task still exits with 0. It reports the failure with logging commands that can carry
 * extra properties, e.g. ##vso[task.issue type=error;source=TaskInternal;]...
 */
export function findTaskFailures(output: string): string[] {
  const failures: string[] = [];
  for (const line of output.split(/\r?\n/)) {
    const command = /^##vso\[task\.(issue|complete)\s+([^\]]*)\](.*)$/i.exec(line);
    if (!command) {
      continue;
    }
    const failed = command[1].toLowerCase() === 'issue' ? 'type=error' : 'result=failed';
    if (command[2].toLowerCase().split(';').indexOf(failed) >= 0) {
      failures.push(command[3]);
    }
  }
  return failures;
}
