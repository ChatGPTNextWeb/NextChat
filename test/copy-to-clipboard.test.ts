import { showToast } from "../app/components/ui-lib";
import Locale from "../app/locales";
import { copyToClipboard } from "../app/utils";

jest.mock("../app/components/ui-lib", () => ({ showToast: jest.fn() }));
jest.mock("../app/store", () => ({}));
jest.mock("../app/locales", () => ({
  Copy: { Success: "copied", Failed: "failed" },
}));

describe("copyToClipboard fallback", () => {
  const originalExecCommand = document.execCommand;

  afterEach(() => {
    document.execCommand = originalExecCommand;
    jest.clearAllMocks();
  });

  test.each([true, false])("reports the copy command result: %s", async (ok) => {
    // jsdom has no Clipboard API, so copying uses the textarea fallback.
    document.execCommand = jest.fn(() => ok);
    await copyToClipboard("meeting notes");

    expect(document.execCommand).toHaveBeenCalledWith("copy");
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith(
      ok ? Locale.Copy.Success : Locale.Copy.Failed,
    );
    expect(document.querySelector("textarea")).toBeNull();
  });
});
