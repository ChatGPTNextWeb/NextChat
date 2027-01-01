import type { TranscriptionConfig } from "../store/config";
import Locale from "../locales";
import { ListItem } from "./ui-lib";

export function TranscriptionConfigList(props: {
  transcriptionConfig: TranscriptionConfig;
  direct: boolean;
  updateConfig: (updater: (config: TranscriptionConfig) => void) => void;
}) {
  const config = props.transcriptionConfig;

  return (
    <>
      <ListItem
        title={Locale.Settings.Transcription.Enable.Title}
        subTitle={
          props.direct
            ? Locale.Settings.Transcription.Enable.SubTitle
            : Locale.Settings.Transcription.Enable.Web
        }
      >
        <input
          aria-label={Locale.Settings.Transcription.Enable.Title}
          type="checkbox"
          checked={config.enable}
          onChange={(event) =>
            props.updateConfig(
              (value) => (value.enable = event.currentTarget.checked),
            )
          }
        />
      </ListItem>
      {config.enable && props.direct && (
        <>
          <ListItem
            title={Locale.Settings.Transcription.Endpoint.Title}
            subTitle={Locale.Settings.Transcription.Endpoint.SubTitle}
          >
            <input
              aria-label={Locale.Settings.Transcription.Endpoint.Title}
              type="text"
              value={config.baseUrl}
              placeholder={Locale.Settings.Transcription.Endpoint.Placeholder}
              onChange={(event) =>
                props.updateConfig(
                  (value) => (value.baseUrl = event.currentTarget.value),
                )
              }
            />
          </ListItem>
          <ListItem title={Locale.Settings.Transcription.Model.Title}>
            <input
              aria-label={Locale.Settings.Transcription.Model.Title}
              type="text"
              value={config.model}
              placeholder={Locale.Settings.Transcription.Model.Placeholder}
              onChange={(event) =>
                props.updateConfig(
                  (value) => (value.model = event.currentTarget.value),
                )
              }
            />
          </ListItem>
        </>
      )}
    </>
  );
}
