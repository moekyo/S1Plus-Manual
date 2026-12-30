#!/usr/bin/env node
"use strict";

const assert = require("assert/strict");
const { createHarness, toPlainObject } = require("./s1plus-test-helpers");

const harness = createHarness();
const { hooks } = harness;
const {
  applyRemoteSnapshotToLocal,
  buildNormalizedSettings,
  exportLocalDataObject,
  getSettings,
  migrateAndValidateRemoteData,
  saveSettings,
  SYNC_REMOTE_APPLY_ORIGIN_OVERWRITE,
  SYNC_REMOTE_APPLY_ORIGIN_PULL_MERGE,
} = hooks;

const legacyFullResult = buildNormalizedSettings({
  imageViewerDefaultFullDisplay: true,
});
assert.equal(
  legacyFullResult.settings.imageViewerDefaultMode,
  "full",
  "旧版完整显示开关应迁移为完整显示模式。"
);
assert.equal(
  Object.prototype.hasOwnProperty.call(
    legacyFullResult.settings,
    "imageViewerDefaultFullDisplay"
  ),
  false,
  "迁移后应清理旧版完整显示字段。"
);
assert.ok(
  legacyFullResult.migrationReasons.includes(
    "image_viewer_default_mode_migrated_from_full_display"
  ),
  "旧版完整显示开关迁移应记录迁移原因。"
);
assert.ok(
  legacyFullResult.migrationReasons.includes(
    "legacy_setting_key_removed:imageViewerDefaultFullDisplay"
  ),
  "旧版完整显示字段清理应记录迁移原因。"
);

const explicitModeWins = buildNormalizedSettings({
  imageViewerDefaultMode: "original",
  imageViewerDefaultFullDisplay: true,
});
assert.equal(
  explicitModeWins.settings.imageViewerDefaultMode,
  "original",
  "同时存在新旧字段时应以有效的新模式为准。"
);

const invalidModeFallsBackToLegacy = buildNormalizedSettings({
  imageViewerDefaultMode: null,
  imageViewerDefaultFullDisplay: true,
});
assert.equal(
  invalidModeFallsBackToLegacy.settings.imageViewerDefaultMode,
  "full",
  "新模式损坏时应回退迁移旧版完整显示开关。"
);

const applyRemoteSettings = async ({
  localMode,
  remoteSettings,
  origin = SYNC_REMOTE_APPLY_ORIGIN_OVERWRITE,
}) => {
  saveSettings({
    ...getSettings(),
    imageViewerDefaultMode: localMode,
  });
  const localObject = await exportLocalDataObject({ useFreshSnapshot: true });
  const remoteSettingsSnapshot = {
    ...JSON.parse(JSON.stringify(localObject.data.settings)),
    ...remoteSettings,
  };
  if (
    !Object.prototype.hasOwnProperty.call(
      remoteSettings,
      "imageViewerDefaultMode"
    )
  ) {
    delete remoteSettingsSnapshot.imageViewerDefaultMode;
  }
  if (
    !Object.prototype.hasOwnProperty.call(
      remoteSettings,
      "imageViewerDefaultFullDisplay"
    )
  ) {
    delete remoteSettingsSnapshot.imageViewerDefaultFullDisplay;
  }
  const remoteFlatGist = {
    ...JSON.parse(JSON.stringify(localObject.data)),
    version: 3.2,
    settings: remoteSettingsSnapshot,
  };
  const remote = await migrateAndValidateRemoteData(remoteFlatGist);
  const result = applyRemoteSnapshotToLocal({
    remoteDataObject: remote,
    origin,
    localDataObject:
      origin === SYNC_REMOTE_APPLY_ORIGIN_PULL_MERGE ? localObject : null,
  });
  assert.equal(result.success, true, "远端设置应能成功导入。");
  return toPlainObject(getSettings()).imageViewerDefaultMode;
};

(async () => {
  assert.equal(
    await applyRemoteSettings({
      localMode: "original",
      remoteSettings: { imageViewerDefaultFullDisplay: true },
    }),
    "full",
    "导入旧版远端完整显示设置应覆盖本地新模式。"
  );
  assert.equal(
    await applyRemoteSettings({
      localMode: "full",
      remoteSettings: { imageViewerDefaultFullDisplay: false },
    }),
    "max-width",
    "导入旧版远端关闭完整显示设置应覆盖本地完整显示模式。"
  );
  assert.equal(
    await applyRemoteSettings({
      localMode: "original",
      remoteSettings: { imageViewerDefaultFullDisplay: true },
      origin: SYNC_REMOTE_APPLY_ORIGIN_PULL_MERGE,
    }),
    "full",
    "合并式拉取旧版远端设置也应迁移旧版完整显示字段。"
  );
  assert.equal(
    await applyRemoteSettings({
      localMode: "max-width",
      remoteSettings: { imageViewerDefaultMode: "original" },
    }),
    "original",
    "远端显式新模式应覆盖本地设置。"
  );

  for (const [mode, expectedLegacyValue] of [
    ["full", true],
    ["original", false],
    ["max-width", false],
  ]) {
    saveSettings({
      ...getSettings(),
      imageViewerDefaultMode: mode,
    });
    const exported = await exportLocalDataObject({ useFreshSnapshot: true });
    assert.equal(
      exported.data.settings.imageViewerDefaultMode,
      mode,
      "导出设置应保留新模式。"
    );
    assert.equal(
      exported.data.settings.imageViewerDefaultFullDisplay,
      expectedLegacyValue,
      "过渡期导出应附带兼容旧客户端的布尔字段。"
    );
  }
  console.log(
    "[image-viewer-default-mode-migration] Legacy migration and import paths verified."
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
