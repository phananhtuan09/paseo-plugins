import { Platform } from "react-native";

// This plugin typechecks without the DOM library. Declare only what this module uses.
interface DomFile {
  readonly name: string;
}
interface DomInput {
  type: string;
  accept: string;
  files: ArrayLike<DomFile> | null;
  onchange: (() => void) | null;
  click(): void;
}
interface DomCanvas {
  width: number;
  height: number;
  getContext(kind: "2d"): { drawImage(image: unknown, ...args: number[]): void } | null;
  toDataURL(type: string): string;
}
interface DomImage {
  width: number;
  height: number;
  onload: (() => void) | null;
  onerror: (() => void) | null;
  src: string;
}
interface DomReader {
  result: string | null;
  onload: (() => void) | null;
  onerror: (() => void) | null;
  readAsDataURL(file: DomFile): void;
}
declare const document: { createElement(tag: string): unknown };
declare const FileReader: new () => DomReader;
declare const Image: new () => DomImage;

export const canPickImage = Platform.OS === "web";

const SIZE = 256;

/** Web and desktop only: pick an image file and return it scaled to 256x256 PNG as base64. */
export function pickAvatarPng(): Promise<string | null> {
  if (!canPickImage) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const input = document.createElement("input") as DomInput;
    input.type = "file";
    input.accept = "image/*";
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("Could not read the image"));
      reader.onload = () => {
        const image = new Image();
        image.onerror = () => reject(new Error("Not a valid image"));
        image.onload = () => {
          const canvas = document.createElement("canvas") as DomCanvas;
          canvas.width = SIZE;
          canvas.height = SIZE;
          const context = canvas.getContext("2d");
          if (!context) return reject(new Error("Canvas is not available"));
          // Center-crop to a square, then scale down.
          const side = Math.min(image.width, image.height);
          context.drawImage(
            image,
            (image.width - side) / 2,
            (image.height - side) / 2,
            side,
            side,
            0,
            0,
            SIZE,
            SIZE,
          );
          resolve(canvas.toDataURL("image/png").replace(/^data:image\/png;base64,/, ""));
        };
        image.src = String(reader.result);
      };
      reader.readAsDataURL(file);
    };
    input.click();
  });
}
