// Descriptions of the built-ins, one file per reference section.
import arrayFunctionsDocs from "./docs/array-functions.json";
import callbacksDocs from "./docs/callbacks.json";
import canvasDocs from "./docs/canvas.json";
import colourAndStyleDocs from "./docs/colour-and-style.json";
import constantsDocs from "./docs/constants.json";
import conversionDocs from "./docs/conversion.json";
import filesDocs from "./docs/files.json";
import imagesAndPixelsDocs from "./docs/images-and-pixels.json";
import inputDocs from "./docs/input.json";
import listsDocs from "./docs/lists.json";
import loopTimeAndCursorDocs from "./docs/loop-time-and-cursor.json";
import mapsDocs from "./docs/maps.json";
import mathDocs from "./docs/math.json";
import offScreenGraphicsDocs from "./docs/off-screen-graphics.json";
import printingDocs from "./docs/printing.json";
import pvectorDocs from "./docs/pvector.json";
import randomAndNoiseDocs from "./docs/random-and-noise.json";
import savingPicturesDocs from "./docs/saving-pictures.json";
import shapesDocs from "./docs/shapes.json";
import stringFunctionsDocs from "./docs/string-functions.json";
import stringMethodsDocs from "./docs/string-methods.json";
import systemValuesDocs from "./docs/system-values.json";
import textAndFontsDocs from "./docs/text-and-fonts.json";
import transformsDocs from "./docs/transforms.json";

/** `params` holds the parameter names of each signature, in order. */
export type Doc = { doc: string; params?: string[][] };

export const DOCS: Record<string, Record<string, Doc>> = {
  "array-functions": arrayFunctionsDocs,
  "callbacks": callbacksDocs,
  "canvas": canvasDocs,
  "colour-and-style": colourAndStyleDocs,
  "constants": constantsDocs,
  "conversion": conversionDocs,
  "files": filesDocs,
  "images-and-pixels": imagesAndPixelsDocs,
  "input": inputDocs,
  "lists": listsDocs,
  "loop-time-and-cursor": loopTimeAndCursorDocs,
  "maps": mapsDocs,
  "math": mathDocs,
  "off-screen-graphics": offScreenGraphicsDocs,
  "printing": printingDocs,
  "pvector": pvectorDocs,
  "random-and-noise": randomAndNoiseDocs,
  "saving-pictures": savingPicturesDocs,
  "shapes": shapesDocs,
  "string-functions": stringFunctionsDocs,
  "string-methods": stringMethodsDocs,
  "system-values": systemValuesDocs,
  "text-and-fonts": textAndFontsDocs,
  "transforms": transformsDocs,
};
