import chaiSource from "chai/chai.js?raw";
import cryptoJsSource from "crypto-js/crypto-js.js?raw";
import type { Libraries } from "./engine";

export const LIBRARIES: Libraries = {
  chai: chaiSource,
  "crypto-js": cryptoJsSource,
};
