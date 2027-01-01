import { jest } from "@jest/globals";
import { fireEvent, render, screen } from "@testing-library/react";

let TranscriptionConfigList: typeof import("../app/components/transcription-config").TranscriptionConfigList;

beforeAll(async () => {
  await import("../app/client/api");
  ({ TranscriptionConfigList } = await import(
    "../app/components/transcription-config"
  ));
});

describe("TranscriptionConfigList", () => {
  test("updates the enable switch", () => {
    const config = {
      enable: false,
      baseUrl: "http://localhost:8000/v1",
      model: "sensevoice",
    };
    const updateConfig = jest.fn((updater: (value: typeof config) => void) => {
      updater(config);
    });

    render(
      <TranscriptionConfigList
        transcriptionConfig={config}
        direct={false}
        updateConfig={updateConfig}
      />,
    );

    fireEvent.click(screen.getByLabelText("Enable voice transcription"));
    expect(config.enable).toBe(true);
  });

  test("shows no provider settings on the web", () => {
    render(
      <TranscriptionConfigList
        transcriptionConfig={{
          enable: true,
          baseUrl: "http://localhost",
          model: "sensevoice",
        }}
        direct={false}
        updateConfig={jest.fn()}
      />,
    );
    expect(screen.getByLabelText("Enable voice transcription")).toBeTruthy();
    expect(screen.queryByLabelText("Transcription endpoint")).toBeNull();
    expect(screen.queryByLabelText("Transcription model")).toBeNull();
    expect(screen.queryByLabelText("Transcription API key")).toBeNull();
  });

  test("updates the endpoint and model on desktop", () => {
    const config = {
      enable: true,
      baseUrl: "http://localhost:8000/v1",
      model: "sensevoice",
    };
    const updateConfig = jest.fn((updater: (value: typeof config) => void) => {
      updater(config);
    });

    render(
      <TranscriptionConfigList
        transcriptionConfig={config}
        direct
        updateConfig={updateConfig}
      />,
    );

    fireEvent.change(screen.getByLabelText("Transcription endpoint"), {
      target: { value: "http://127.0.0.1:9000/v1" },
    });
    fireEvent.change(screen.getByLabelText("Transcription model"), {
      target: { value: "fun-asr-nano" },
    });
    expect(config).toEqual({
      enable: true,
      baseUrl: "http://127.0.0.1:9000/v1",
      model: "fun-asr-nano",
    });
    expect(screen.queryByLabelText("Transcription API key")).toBeNull();
  });
});
