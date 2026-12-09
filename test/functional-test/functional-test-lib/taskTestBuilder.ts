import { pathExistsSync, createReadStream, readdirSync, emptyDirSync, ensureDirSync, existsSync, moveSync, readJsonSync, writeJsonSync } from 'fs-extra';
import path = require('path');
import os = require('os');
import unzip = require('unzip-stream');
import process = require('process');

import * as Debug from 'debug';
const debug = Debug('taskTest:builder');
const packageNamePrefix = 'microsoft-IsvExpTools.PowerPlatform-BuildTools-EXPERIMENTAL-';
const packageExtenstion = '.vsix';
const testTempDir = 'pp-bt-test';
// maps each task's folder in the .vsix (e.g. /tasks/whoami/whoami-v2) to its installed folder
export const taskLocationsFile = 'task-locations.json';

export const enum AuthTypes {
  Legacy = "PowerPlatformEnvironment",
  SPN = "PowerPlatformSPN",
}
export class TaskTestBuilder {
  packageDirectory: string;
  taskRootPath: string;
  outDir: string;

  constructor(authType: AuthTypes, packageDirectory: string) {
    if (process.env.NODE_ENV === 'development') {
      // create a .env file in root directory for testing locally with NODE_ENV = "development"
      require('dotenv').config();
    }
    this.outDir = path.resolve(__dirname, '..', '..', '..', 'out');
    // convince tasks-under-test to run as if they were launched on an AzDevOps agent:
    process.env['AGENT_JOBNAME'] = "AzDO job";

    process.env['INPUT_AUTHENTICATIONTYPE'] = authType;
    debug(`Selected authentication mode: ${process.env.INPUT_AUTHENTICATIONTYPE} `);

    const envUrl = process.env['PA_BT_ORG_URL'] ?? 'https://ppbt-comp-test.crm.dynamics.com';

    if (authType == AuthTypes.Legacy)
      this.setPasswordBasedAuthEnvironmentVariables(authType, envUrl);

    if (authType == AuthTypes.SPN)
      this.setSpnBasedAuthEnvironmentvariables(authType, envUrl);

    this.packageDirectory = packageDirectory;
    this.taskRootPath = path.resolve(this.outDir, testTempDir);
  }

  private setPasswordBasedAuthEnvironmentVariables(authType: AuthTypes, envUrl: string) {
    const username = process.env['PA_BT_ORG_USER'] ?? 'ppdevautomation@ppdevtools.onmicrosoft.com';
    const password = process.env['PA_BT_ORG_PASSWORD'];
    if (!password && authType === AuthTypes.Legacy) {
      throw new Error("Require PA_BT_ORG_PASSWORD environment variable to be set!");
    }

    process.env['INPUT_POWERPLATFORMENVIRONMENT'] = "CDS_ORG";
    process.env['ENDPOINT_AUTH_CDS_ORG'] = `{ "parameters": { "username": "${username}", "password": "${password}" } }`;
    process.env['ENDPOINT_URL_CDS_ORG'] = envUrl;
  }

  private setSpnBasedAuthEnvironmentvariables(authType: AuthTypes, envUrl: string) {
    const appId = process.env['PA_BT_ORG_SPN_ID'] ?? '8a7729e0-2b71-4919-a89a-c789d0a9720a';
    const tenantId = process.env['PA_BT_ORG_SPN_TENANT_ID'] ?? '3041a058-5110-495a-a575-b2a5571d9eac';
    const clientSecret = process.env['PA_BT_ORG_SPNKEY'];
    if (!clientSecret && authType === AuthTypes.SPN) {
      throw new Error("Require PA_BT_ORG_SPNKEY env variable to be set!");
    }

    process.env['INPUT_PowerPlatformSpn'] = 'PP_SPN';
    process.env['ENDPOINT_AUTH_PP_SPN'] = `{ "parameters": { "applicationId": "${appId}", "tenantId": "${tenantId}", "clientSecret": "${clientSecret}" } }`;
    process.env['ENDPOINT_URL_PP_SPN'] = envUrl;
  }

  initializeTestFiles(successCallBack: Function): string {
    const packageToTestPath = this.resolvePackageToTestPath();
    this.unzipVsix(packageToTestPath, successCallBack);
    return this.taskRootPath;
  }

  private resolvePackageToTestPath() {

    if (!existsSync(this.packageDirectory))
      throw new Error(`Packages directory does not exist: ${this.packageDirectory}`);

    const packageToTest = readdirSync(this.packageDirectory)
      .filter((file) => file.startsWith(packageNamePrefix) && file.endsWith(packageExtenstion))
      .map(file => path.resolve(this.packageDirectory, file))
      .slice(0, 1)[0];

    if (!pathExistsSync(packageToTest)) {
      throw new Error(`Cannot run component tests before the tasks are packaged! Run 'gulp pack | repack' first.`);
    }
    return packageToTest;
  }

  private unzipVsix(packageToTest: string, callBack: Function) {
    ensureDirSync(this.taskRootPath);
    this.cleanUpTestFiles();

    debug(`Unzipping ${packageToTest} to ${this.taskRootPath}...`);
    createReadStream(packageToTest)
      .pipe(unzip.Extract({ path: this.taskRootPath }))
      .on("close", () => {
        installTasksLikeAgent(this.taskRootPath);
        callBack.call(this);
      })
      .on("error", (error: any) => {
        throw new Error(`Failed to extract ${packageToTest} to ${this.taskRootPath}: error: ${error}`);
      });
  }

  cleanUpTestFiles() {
    debug(`Cleaning up test files from ${this.taskRootPath}...`);
    emptyDirSync(this.taskRootPath);
  }

}

/**
 * Moves the tasks extracted from the .vsix into the agent's task cache layout,
 * <root>/_work/_tasks/<name>_<id>/<version>. Tasks only accept a PAC CLI that the Tool Installer
 * placed in that same cache (see validatePacPath in src/host/BuildToolsRunnerParams.ts).
 */
export function installTasksLikeAgent(root: string): void {
  const extractedTasks = path.join(root, 'tasks');
  const taskCache = path.join(root, '_work', '_tasks');
  const locations: { [vsixFolder: string]: string } = {};
  for (const task of readdirSync(extractedTasks)) {
    for (const folder of readdirSync(path.join(extractedTasks, task))) {
      const source = path.join(extractedTasks, task, folder);
      if (!existsSync(path.join(source, 'task.json'))) {
        continue;
      }
      const { name, id, version } = readJsonSync(path.join(source, 'task.json'));
      const target = path.join(taskCache, `${name}_${id}`, `${version.Major}.${version.Minor}.${version.Patch}`);
      moveSync(source, target);
      locations[`/tasks/${task}/${folder}`] = target;
    }
  }
  writeJsonSync(path.join(root, taskLocationsFile), locations, { spaces: 2 });
}
