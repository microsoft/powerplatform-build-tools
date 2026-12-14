// Copyright (c) Microsoft Corporation.
// Licensed under the MIT License.

import { execFileSync } from "child_process";
import { expect } from "chai";

function filterFiles(targetOs: string): string[] {
  const script = `
    import path from "node:path";
    import { createBinFileFilter } from "./gulp/pack.mjs";
    const root = path.resolve("bin");
    const filter = createBinFileFilter(root, process.argv[1]);
    const paths = [
      "pac/tools/pac.exe",
      "pac_linux/tools/pac",
      "pac/tools/templates/solution/Other/template_Solution.xml",
      "pac/tools/runtimes/win-x86/native/msalruntime_x86.dll",
      "pac/tools/runtimes/win-arm64/native/msalruntime_arm64.dll",
      "pac/tools/pac.pdb",
      "pac/_rels/.rels",
    ];
    console.log(JSON.stringify(paths.filter(p => filter(path.join(root, p)))));
  `;
  return JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", script, targetOs], {
    encoding: "utf8",
  }));
}

describe("PAC package file filter", () => {
  it("preserves templates and Windows native runtimes in the default package", () => {
    const files = filterFiles("");
    expect(files).to.include("pac/tools/pac.exe");
    expect(files).to.include("pac_linux/tools/pac");
    expect(files).to.include("pac/tools/templates/solution/Other/template_Solution.xml");
    expect(files).to.include("pac/tools/runtimes/win-x86/native/msalruntime_x86.dll");
    expect(files).to.include("pac/tools/runtimes/win-arm64/native/msalruntime_arm64.dll");
    expect(files).not.to.include("pac/tools/pac.pdb");
    expect(files).not.to.include("pac/_rels/.rels");
  });

  it("filters only the other operating system for OS-specific packages", () => {
    const windows = filterFiles("windows");
    expect(windows).to.include("pac/tools/pac.exe");
    expect(windows).not.to.include("pac_linux/tools/pac");
    const linux = filterFiles("linux");
    expect(linux).to.include("pac_linux/tools/pac");
    expect(linux).not.to.include("pac/tools/pac.exe");
  });
});
