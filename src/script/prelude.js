var __zman = (function () {
  var input = JSON.parse(__zmanInputJson);
  var event = input.event;
  var isPre = event === "prerequest";
  var scopes = {};
  input.scopes.forEach(function (scope) {
    scopes[scope.name] = { available: scope.available, values: Object.assign({}, scope.values) };
  });
  var local = Object.assign({}, input.local);
  var varOps = [];
  var tests = [];
  var request = JSON.parse(JSON.stringify(input.request));
  var requestChanged = false;
  var currentScript = "";
  var chaiModule = null;
  var MAX_VALUE_LENGTH = 1048576;
  var MAX_KEY_LENGTH = 1000;
  var MAX_ENTRIES = 1000;

  function checkVariable(key, text) {
    if (key.length > MAX_KEY_LENGTH) throw new Error("Variable names are limited to " + MAX_KEY_LENGTH + " characters");
    if (text.length > MAX_VALUE_LENGTH) throw new Error("The value for '" + key + "' is larger than 1 MB and was not saved");
  }

  function unsupported(name) {
    return function () {
      throw new Error(name + " is not supported in zman");
    };
  }

  function chai() {
    if (!chaiModule) chaiModule = __zmanRequireLibrary("chai");
    return chaiModule;
  }

  function assertionFailed(message) {
    var AssertionError = chai().AssertionError;
    throw new AssertionError(message);
  }

  function stringValue(value) {
    if (value === undefined || value === null) return String(value);
    if (typeof value === "object") {
      try {
        return JSON.stringify(value);
      } catch (e) {
        return String(value);
      }
    }
    return String(value);
  }

  function errorText(error) {
    if (error && typeof error === "object" && typeof error.message === "string") {
      return error.name && error.name !== "Error" ? error.name + ": " + error.message : error.message;
    }
    return String(error);
  }

  function variable(name) {
    var key = String(name);
    if (Object.prototype.hasOwnProperty.call(local, key)) return local[key];
    var order = ["environment", "collection", "globals"];
    for (var i = 0; i < order.length; i++) {
      var scope = scopes[order[i]];
      if (scope && scope.available && Object.prototype.hasOwnProperty.call(scope.values, key)) return scope.values[key];
    }
    return undefined;
  }

  function replaceIn(text) {
    if (typeof text !== "string") return text;
    return text.replace(/\{\{([^{}]+?)\}\}/g, function (match, name) {
      var value = variable(name.trim());
      return value === undefined ? match : value;
    });
  }

  function scopeApi(name) {
    var missing = name === "environment" ? "No active environment" : name === "collection" ? "Request is not in a collection" : "Globals are not available";
    function scope() {
      return scopes[name];
    }
    function writable() {
      var current = scope();
      if (!current || !current.available) throw new Error(missing);
      return current;
    }
    return {
      get: function (key) {
        var current = scope();
        if (!current || !current.available) return undefined;
        return Object.prototype.hasOwnProperty.call(current.values, String(key)) ? current.values[String(key)] : undefined;
      },
      has: function (key) {
        var current = scope();
        return !!current && current.available && Object.prototype.hasOwnProperty.call(current.values, String(key));
      },
      set: function (key, value) {
        var current = writable();
        var text = stringValue(value);
        checkVariable(String(key), text);
        if (varOps.length >= MAX_ENTRIES) throw new Error("Scripts can change at most " + MAX_ENTRIES + " variables per send");
        current.values[String(key)] = text;
        varOps.push({ scope: name, op: "set", key: String(key), value: text });
      },
      unset: function (key) {
        var current = writable();
        if (varOps.length >= MAX_ENTRIES) throw new Error("Scripts can change at most " + MAX_ENTRIES + " variables per send");
        delete current.values[String(key)];
        varOps.push({ scope: name, op: "unset", key: String(key) });
      },
      clear: function () {
        var current = writable();
        if (varOps.length >= MAX_ENTRIES) throw new Error("Scripts can change at most " + MAX_ENTRIES + " variables per send");
        current.values = {};
        varOps.push({ scope: name, op: "clear" });
      },
      toObject: function () {
        var current = scope();
        return current && current.available ? Object.assign({}, current.values) : {};
      },
      replaceIn: replaceIn,
    };
  }

  function headerList(pairs, canChange) {
    function find(key) {
      var wanted = String(key).toLowerCase();
      for (var i = 0; i < pairs.length; i++) if (pairs[i][0].toLowerCase() === wanted) return i;
      return -1;
    }
    function entry(header) {
      if (header && typeof header === "object") return [String(header.key), stringValue(header.value)];
      var text = String(header);
      var colon = text.indexOf(":");
      return colon < 0 ? [text.trim(), ""] : [text.slice(0, colon).trim(), text.slice(colon + 1).trim()];
    }
    return {
      get: function (key) {
        var index = find(key);
        return index < 0 ? undefined : pairs[index][1];
      },
      has: function (key, value) {
        var index = find(key);
        if (index < 0) return false;
        return value === undefined || pairs[index][1] === String(value);
      },
      toObject: function () {
        var out = {};
        pairs.forEach(function (pair) {
          if (!Object.prototype.hasOwnProperty.call(out, pair[0])) out[pair[0]] = pair[1];
        });
        return out;
      },
      all: function () {
        return pairs.map(function (pair) {
          return { key: pair[0], value: pair[1] };
        });
      },
      each: function (fn) {
        pairs.forEach(function (pair) {
          fn({ key: pair[0], value: pair[1] });
        });
      },
      count: function () {
        return pairs.length;
      },
      add: function (header) {
        canChange();
        pairs.push(entry(header));
      },
      upsert: function (header) {
        canChange();
        var next = entry(header);
        var index = find(next[0]);
        if (index < 0) pairs.push(next);
        else pairs[index] = next;
      },
      remove: function (key) {
        canChange();
        var wanted = typeof key === "object" && key !== null ? String(key.key) : String(key);
        for (var i = pairs.length - 1; i >= 0; i--) if (pairs[i][0].toLowerCase() === wanted.toLowerCase()) pairs.splice(i, 1);
      },
    };
  }

  function requestChange() {
    if (!isPre) throw new Error("pm.request can only be changed in pre-request scripts");
    requestChanged = true;
  }

  function readOnly() {
    throw new Error("Response headers cannot be changed");
  }

  var requestUrl = {
    toString: function () {
      return request.url;
    },
    update: function (url) {
      requestChange();
      request.url = String(url);
    },
  };

  var requestApi = {
    get method() {
      return request.method;
    },
    set method(value) {
      requestChange();
      request.method = String(value).toUpperCase();
    },
    get url() {
      return requestUrl;
    },
    set url(value) {
      requestChange();
      request.url = String(value);
    },
    headers: headerList(request.headers, requestChange),
    body: {
      get mode() {
        return request.body.mode;
      },
      get raw() {
        return request.body.raw;
      },
      set raw(value) {
        requestChange();
        if (request.body.mode !== "raw") throw new Error("Only raw bodies can be changed from a script");
        request.body.raw = String(value);
      },
      update: function (value) {
        requestChange();
        if (request.body.mode !== "raw") throw new Error("Only raw bodies can be changed from a script");
        request.body.raw = typeof value === "object" && value !== null && "raw" in value ? String(value.raw) : String(value);
      },
      toString: function () {
        return request.body.raw === undefined ? "" : request.body.raw;
      },
    },
  };

  function responseApi(data) {
    var headers = headerList(data.headers, readOnly);
    function text() {
      if (data.text === null) throw new Error("The response body is binary or too large to read in a script");
      return data.text;
    }
    function json() {
      var body = text();
      try {
        return JSON.parse(body);
      } catch (e) {
        throw new Error("Response is not valid JSON");
      }
    }
    function readPath(value, path) {
      var parts = String(path)
        .replace(/\[(\w+)\]/g, ".$1")
        .split(".")
        .filter(function (part) {
          return part !== "";
        });
      for (var i = 0; i < parts.length; i++) {
        if (value === null || typeof value !== "object" || !(parts[i] in value)) return { found: false };
        value = value[parts[i]];
      }
      return { found: true, value: value };
    }
    function isJson() {
      var type = headers.get("content-type") || "";
      return /json/i.test(type);
    }
    function assertions(negate) {
      function check(passed, message, negatedMessage) {
        if (negate ? passed : !passed) assertionFailed(negate ? negatedMessage : message);
      }
      function statusIn(low, high, label) {
        check(
          data.code >= low && data.code <= high,
          "expected response code to be " + label + " but found " + data.code,
          "expected response code to not be " + label + " but found " + data.code,
        );
      }
      var have = {
        status: function (expected) {
          if (typeof expected === "number") {
            check(data.code === expected, "expected response to have status code " + expected + " but got " + data.code, "expected response to not have status code " + expected);
          } else {
            check(data.status === String(expected), "expected response to have status reason '" + expected + "' but got '" + data.status + "'", "expected response to not have status reason '" + expected + "'");
          }
        },
        header: function (key, value) {
          if (value === undefined) {
            check(headers.has(key), "expected response to have header with key '" + key + "'", "expected response to not have header with key '" + key + "'");
          } else {
            var actual = headers.get(key);
            check(actual === String(value), "expected '" + key + "' response header to be '" + value + "' but got '" + actual + "'", "expected '" + key + "' response header to not be '" + value + "'");
          }
        },
        body: function (expected) {
          var body = text();
          if (expected === undefined) check(body.length > 0, "expected response to have content in body", "expected response to not have content in body");
          else if (expected instanceof RegExp) check(expected.test(body), "expected response body to match " + expected, "expected response body to not match " + expected);
          else check(body === String(expected), "expected response body to equal '" + expected + "'", "expected response body to not equal '" + expected + "'");
        },
        jsonBody: function (path, value) {
          var parsed;
          try {
            parsed = JSON.parse(text());
          } catch (e) {
            check(false, "expected response body to be a valid json", "expected response body to not be a valid json");
            return;
          }
          if (path === undefined) {
            check(true, "", "expected response body to not be a valid json");
            return;
          }
          var found = readPath(parsed, path);
          if (arguments.length < 2) {
            check(found.found, "expected response body json to have path '" + path + "'", "expected response body json to not have path '" + path + "'");
          } else {
            check(
              found.found && chai().util.eql(found.value, value),
              "expected response body json at '" + path + "' to equal " + stringValue(value) + " but got " + stringValue(found.value),
              "expected response body json at '" + path + "' to not equal " + stringValue(value),
            );
          }
        },
      };
      var be = {};
      Object.defineProperties(be, {
        ok: { get: function () { check(data.code === 200, "expected response code to be 200 but found " + data.code, "expected response code to not be 200"); return be; } },
        success: { get: function () { statusIn(200, 299, "2XX"); return be; } },
        clientError: { get: function () { statusIn(400, 499, "4XX"); return be; } },
        serverError: { get: function () { statusIn(500, 599, "5XX"); return be; } },
        error: { get: function () { statusIn(400, 599, "4XX or 5XX"); return be; } },
        json: {
          get: function () {
            var valid = false;
            try {
              JSON.parse(text());
              valid = isJson();
            } catch (e) {
              valid = false;
            }
            check(valid, "expected response to be json", "expected response to not be json");
            return be;
          },
        },
      });
      return { have: have, be: be };
    }
    var positive = assertions(false);
    var negative = assertions(true);
    return {
      code: data.code,
      status: data.status,
      responseTime: data.responseTime,
      responseSize: data.responseSize,
      headers: headers,
      text: text,
      json: json,
      to: { have: positive.have, be: positive.be, not: { have: negative.have, be: negative.be } },
    };
  }

  var response = input.response ? responseApi(input.response) : null;

  function recordTest(result) {
    if (tests.length >= MAX_ENTRIES) throw new Error("A send can record at most " + MAX_ENTRIES + " tests");
    if (result.name.length > MAX_KEY_LENGTH) result.name = result.name.slice(0, MAX_KEY_LENGTH) + "…";
    tests.push(result);
  }

  function test(name, fn) {
    var result = { name: String(name), passed: true, script: currentScript };
    try {
      var returned = typeof fn === "function" ? fn() : undefined;
      if (returned && typeof returned.then === "function") {
        result.passed = false;
        result.error = "async tests are not supported in zman";
      }
    } catch (error) {
      result.passed = false;
      result.error = errorText(error);
    }
    recordTest(result);
  }
  test.skip = function (name) {
    recordTest({ name: String(name), passed: true, skipped: true, script: currentScript });
  };

  function expect() {
    var api = chai();
    return api.expect.apply(api, arguments);
  }
  expect.fail = function () {
    var api = chai();
    return api.expect.fail.apply(api, arguments);
  };

  var pm = {
    test: test,
    expect: expect,
    info: { eventName: event, requestName: input.info.requestName, requestId: input.info.requestId, iteration: input.info.iteration },
    request: requestApi,
    globals: scopeApi("globals"),
    collectionVariables: scopeApi("collection"),
    environment: scopeApi("environment"),
    variables: {
      get: variable,
      has: function (key) {
        return variable(key) !== undefined;
      },
      set: function (key, value) {
        var text = stringValue(value);
        checkVariable(String(key), text);
        if (!Object.prototype.hasOwnProperty.call(local, String(key)) && Object.keys(local).length >= MAX_ENTRIES) {
          throw new Error("pm.variables can hold at most " + MAX_ENTRIES + " values");
        }
        local[String(key)] = text;
      },
      unset: function (key) {
        delete local[String(key)];
      },
      toObject: function () {
        var out = {};
        ["globals", "collection", "environment"].forEach(function (name) {
          var scope = scopes[name];
          if (scope && scope.available) Object.assign(out, scope.values);
        });
        return Object.assign(out, local);
      },
      replaceIn: replaceIn,
    },
    iterationData: {
      get: function () {
        return undefined;
      },
      has: function () {
        return false;
      },
      toObject: function () {
        return {};
      },
    },
    sendRequest: unsupported("pm.sendRequest"),
    execution: { setNextRequest: unsupported("pm.execution.setNextRequest"), skipRequest: unsupported("pm.execution.skipRequest") },
    visualizer: { set: unsupported("pm.visualizer") },
  };
  Object.defineProperty(pm, "response", {
    get: function () {
      if (!response) throw new Error("pm.response is only available in post-response scripts");
      return response;
    },
  });
  ["cookies", "vault"].forEach(function (name) {
    Object.defineProperty(pm, name, { get: unsupported("pm." + name) });
  });

  var SUPPORTED_MODULES = { "crypto-js": true, chai: true };

  function requireModule(name) {
    if (!Object.prototype.hasOwnProperty.call(SUPPORTED_MODULES, name)) throw new Error("require('" + name + "') is not supported in zman");
    return __zmanRequireLibrary(name);
  }

  var BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

  function btoa(value) {
    var text = String(value);
    var out = "";
    for (var i = 0; i < text.length; i += 3) {
      var a = text.charCodeAt(i);
      var b = text.charCodeAt(i + 1);
      var c = text.charCodeAt(i + 2);
      if (a > 255 || b > 255 || c > 255) throw new Error("btoa: the string contains characters outside of Latin1");
      var triple = (a << 16) | ((b || 0) << 8) | (c || 0);
      out += BASE64[(triple >> 18) & 63] + BASE64[(triple >> 12) & 63];
      out += i + 1 < text.length ? BASE64[(triple >> 6) & 63] : "=";
      out += i + 2 < text.length ? BASE64[triple & 63] : "=";
    }
    return out;
  }

  function atob(value) {
    var text = String(value).replace(/[\s=]+/g, "");
    if (/[^A-Za-z0-9+/]/.test(text) || text.length % 4 === 1) throw new Error("atob: the string is not valid base64");
    var out = "";
    var bits = 0;
    var buffer = 0;
    for (var i = 0; i < text.length; i++) {
      buffer = (buffer << 6) | BASE64.indexOf(text[i]);
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        out += String.fromCharCode((buffer >> bits) & 255);
      }
    }
    return out;
  }

  function legacyResponseHeaders() {
    return response ? response.headers.toObject() : {};
  }

  function legacyRequestHeaders() {
    var out = {};
    request.headers.forEach(function (pair) {
      out[pair[0]] = pair[1];
    });
    return out;
  }

  var postman = {
    setEnvironmentVariable: function (key, value) {
      pm.environment.set(key, value);
    },
    getEnvironmentVariable: function (key) {
      return pm.environment.get(key);
    },
    clearEnvironmentVariable: function (key) {
      pm.environment.unset(key);
    },
    clearEnvironmentVariables: function () {
      pm.environment.clear();
    },
    setGlobalVariable: function (key, value) {
      pm.globals.set(key, value);
    },
    getGlobalVariable: function (key) {
      return pm.globals.get(key);
    },
    clearGlobalVariable: function (key) {
      pm.globals.unset(key);
    },
    clearGlobalVariables: function () {
      pm.globals.clear();
    },
    getResponseHeader: function (key) {
      return response ? response.headers.get(key) : undefined;
    },
    setNextRequest: unsupported("postman.setNextRequest"),
  };

  Object.defineProperty(String.prototype, "has", {
    configurable: true,
    writable: true,
    value: function (part) {
      return this.indexOf(part) !== -1;
    },
  });

  var globalObject = globalThis;
  globalObject.pm = pm;
  globalObject.postman = postman;
  globalObject.require = requireModule;
  globalObject.atob = atob;
  globalObject.btoa = btoa;
  Object.defineProperty(globalObject, "CryptoJS", {
    configurable: true,
    get: function () {
      return __zmanRequireLibrary("crypto-js");
    },
  });
  Object.defineProperty(globalObject, "_", { configurable: true, get: unsupported("lodash (_)") });
  globalObject.request = {
    get url() {
      return request.url;
    },
    get method() {
      return request.method;
    },
    get headers() {
      return legacyRequestHeaders();
    },
    get data() {
      return request.body.raw === undefined ? {} : request.body.raw;
    },
  };
  globalObject.iteration = input.info.iteration;
  if (response) {
    globalObject.responseBody = input.response.text === null ? "" : input.response.text;
    globalObject.responseCode = { code: input.response.code, name: input.response.status, detail: input.response.status };
    globalObject.responseTime = input.response.responseTime;
    globalObject.responseHeaders = legacyResponseHeaders();
  }
  Object.defineProperty(globalObject, "environment", {
    configurable: true,
    get: function () {
      return pm.environment.toObject();
    },
  });
  Object.defineProperty(globalObject, "globals", {
    configurable: true,
    get: function () {
      return pm.globals.toObject();
    },
  });

  return {
    begin: function (name) {
      currentScript = name;
      globalObject.tests = {};
    },
    end: function () {
      var legacy = globalObject.tests;
      if (legacy && typeof legacy === "object") {
        Object.keys(legacy).forEach(function (name) {
          var passed = !!legacy[name];
          var result = { name: name, passed: passed, script: currentScript };
          if (!passed) result.error = "Test failed";
          recordTest(result);
        });
      }
      globalObject.tests = {};
    },
    finish: function () {
      var output = { varOps: varOps, local: local, tests: tests };
      if (isPre && requestChanged) output.request = request;
      __zmanEmit(JSON.stringify(output));
    },
  };
})();

function __zmanBegin(name) {
  __zman.begin(name);
}

function __zmanEnd() {
  __zman.end();
}
