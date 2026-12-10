export const parseRgbaColor = (colorText) => {
  const colorTextSafe = String(colorText || "").trim();
  const namedColorMap = {
    black: "#000000",
    white: "#ffffff",
    transparent: "rgba(0, 0, 0, 0)",
  };
  if (Object.prototype.hasOwnProperty.call(namedColorMap, colorTextSafe.toLowerCase())) {
    return parseRgbaColor(namedColorMap[colorTextSafe.toLowerCase()]);
  }
  const bareHexMatch = colorTextSafe.match(/^([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (bareHexMatch) {
    return parseRgbaColor(`#${bareHexMatch[1]}`);
  }
  const hexMatch = colorTextSafe.match(/^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
  if (hexMatch) {
    const hex = hexMatch[1];
    const expandHex = (input) =>
      input.length <= 4
        ? input
          .split("")
          .map((char) => `${char}${char}`)
          .join("")
        : input;
    const normalizedHex = expandHex(hex);
    const hasAlpha = normalizedHex.length === 8;
    const alphaHex = hasAlpha ? normalizedHex.slice(6, 8) : "ff";
    return {
      r: Number.parseInt(normalizedHex.slice(0, 2), 16),
      g: Number.parseInt(normalizedHex.slice(2, 4), 16),
      b: Number.parseInt(normalizedHex.slice(4, 6), 16),
      a: Number.parseInt(alphaHex, 16) / 255,
    };
  }
  const rgbMatch = colorTextSafe.match(
    /^rgba?\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)(?:\s*,\s*(\d*\.?\d+))?\s*\)$/i
  );
  if (!rgbMatch) {
    return null;
  }

  const toChannel = (raw) =>
    Math.max(0, Math.min(255, Math.round(Number.parseFloat(raw))));
  const alphaRaw = Number.parseFloat(rgbMatch[4]);
  return {
    r: toChannel(rgbMatch[1]),
    g: toChannel(rgbMatch[2]),
    b: toChannel(rgbMatch[3]),
    a: Number.isFinite(alphaRaw) ? Math.max(0, Math.min(1, alphaRaw)) : 1,
  };
};

export const toLinearSrgb = (channel) => {
  const normalized = Math.max(0, Math.min(255, channel)) / 255;
  return normalized <= 0.04045
    ? normalized / 12.92
    : ((normalized + 0.055) / 1.055) ** 2.4;
};

export const getRelativeLuminance = (color) =>
  0.2126 * toLinearSrgb(color.r) +
  0.7152 * toLinearSrgb(color.g) +
  0.0722 * toLinearSrgb(color.b);

export const getContrastRatio = (colorA, colorB) => {
  const luminanceA = getRelativeLuminance(colorA);
  const luminanceB = getRelativeLuminance(colorB);
  const lighter = Math.max(luminanceA, luminanceB);
  const darker = Math.min(luminanceA, luminanceB);
  return (lighter + 0.05) / (darker + 0.05);
};

export const blendRgbaOver = (foreground, background) => {
  const fgAlpha = Math.max(0, Math.min(1, Number(foreground.a) || 0));
  const bgAlpha = Math.max(0, Math.min(1, Number(background.a) || 1));
  const outAlpha = fgAlpha + bgAlpha * (1 - fgAlpha);
  if (outAlpha <= 0) {
    return { r: 0, g: 0, b: 0, a: 0 };
  }
  return {
    r: Math.round(
      (foreground.r * fgAlpha + background.r * bgAlpha * (1 - fgAlpha)) /
      outAlpha
    ),
    g: Math.round(
      (foreground.g * fgAlpha + background.g * bgAlpha * (1 - fgAlpha)) /
      outAlpha
    ),
    b: Math.round(
      (foreground.b * fgAlpha + background.b * bgAlpha * (1 - fgAlpha)) /
      outAlpha
    ),
    a: outAlpha,
  };
};
