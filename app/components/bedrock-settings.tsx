import { useState } from "react";
import { useAccessStore, useAppConfig } from "../store";
import { getClientConfig } from "../config/client";
import { discoverBedrockModels } from "../client/platforms/bedrock";
import Locale from "../locales";
import { ListItem, PasswordInput, showToast } from "./ui-lib";
import { IconButton } from "./button";

export function BedrockSettings() {
  const access = useAccessStore();
  const labels = Locale.Settings.Access.Bedrock;
  const [busy, setBusy] = useState(false);
  const desktop = getClientConfig()?.buildMode === "export";
  async function refresh(service: "runtime" | "mantle") {
    setBusy(true);
    try {
      const models = await discoverBedrockModels(service);
      useAppConfig.getState().update((config) => {
        const known = new Set(
          config.models
            .filter((m) => m.provider?.id === "bedrock")
            .map((m) => m.name),
        );
        config.models.push(...models.filter((m) => !known.has(m.name)));
      });
      showToast(labels.Refresh + " · " + models.length);
    } catch (error) {
      showToast(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {desktop && (
        <ListItem title={labels.Server}>
          <input
            type="text"
            inputMode="url"
            style={{ width: "min(46vw, 28em)" }}
            aria-label={labels.Server}
            value={access.bedrockServer}
            placeholder="https://nextchat.example.com"
            onChange={(event) =>
              access.update(
                (current) =>
                  (current.bedrockServer = event.currentTarget.value),
              )
            }
          />
        </ListItem>
      )}
      <ListItem title={labels.Region}>
        <input
          type="text"
          aria-label={labels.Region}
          placeholder="us-east-1"
          value={access.bedrockRegion}
          onChange={(event) =>
            access.update(
              (current) => (current.bedrockRegion = event.currentTarget.value),
            )
          }
        />
      </ListItem>
      <ListItem title={labels.Key} subTitle={labels.Hint}>
        <PasswordInput
          aria={Locale.Settings.ShowPassword}
          aria-label={labels.Key}
          autoComplete="off"
          value={access.bedrockApiKey}
          onChange={(event) =>
            access.update(
              (current) => (current.bedrockApiKey = event.currentTarget.value),
            )
          }
        />
      </ListItem>
      {getClientConfig()?.isApp && (
        <ListItem title={Locale.Settings.Access.AccessCode.Title}>
          <PasswordInput
            aria={Locale.Settings.ShowPassword}
            aria-label={Locale.Settings.Access.AccessCode.Title}
            value={access.accessCode}
            onChange={(event) =>
              access.update(
                (current) => (current.accessCode = event.currentTarget.value),
              )
            }
          />
        </ListItem>
      )}
      <ListItem title={labels.Refresh}>
        <div style={{ display: "flex", gap: 8 }}>
          <IconButton
            bordered
            disabled={busy}
            text="Runtime"
            onClick={() => refresh("runtime")}
          />
          <IconButton
            bordered
            disabled={busy}
            text="Mantle"
            onClick={() => refresh("mantle")}
          />
        </div>
      </ListItem>
    </>
  );
}
