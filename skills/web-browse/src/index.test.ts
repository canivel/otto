import { describe, it, expect } from "vitest";
import { isInternalUrl } from "./index.js";

describe("isInternalUrl", () => {
  describe("should block private IPv4 ranges", () => {
    it("blocks 10.x.x.x range", () => {
      expect(isInternalUrl("http://10.0.0.1")).toBe(true);
      expect(isInternalUrl("http://10.255.255.255")).toBe(true);
      expect(isInternalUrl("http://10.0.0.1:8080/path")).toBe(true);
    });

    it("blocks 172.16-31.x.x range", () => {
      expect(isInternalUrl("http://172.16.0.1")).toBe(true);
      expect(isInternalUrl("http://172.20.0.1")).toBe(true);
      expect(isInternalUrl("http://172.31.255.255")).toBe(true);
      // 172.32+ is not private
      expect(isInternalUrl("http://172.32.0.1")).toBe(false);
    });

    it("blocks 192.168.x.x range", () => {
      expect(isInternalUrl("http://192.168.0.1")).toBe(true);
      expect(isInternalUrl("http://192.168.1.1")).toBe(true);
      expect(isInternalUrl("http://192.168.255.255:3000")).toBe(true);
    });
  });

  describe("should block loopback addresses", () => {
    it("blocks localhost", () => {
      expect(isInternalUrl("http://localhost")).toBe(true);
      expect(isInternalUrl("http://localhost:3000")).toBe(true);
      expect(isInternalUrl("https://localhost/api")).toBe(true);
    });

    it("blocks 127.x.x.x", () => {
      expect(isInternalUrl("http://127.0.0.1")).toBe(true);
      expect(isInternalUrl("http://127.0.0.1:8080")).toBe(true);
    });
  });

  describe("should block link-local addresses", () => {
    it("blocks 169.254.x.x range", () => {
      expect(isInternalUrl("http://169.254.0.1")).toBe(true);
      expect(isInternalUrl("http://169.254.255.255")).toBe(true);
    });
  });

  describe("should block .local and .internal domains", () => {
    it("blocks .local domains", () => {
      expect(isInternalUrl("http://myserver.local")).toBe(true);
      expect(isInternalUrl("http://db.local:5432")).toBe(true);
    });

    it("blocks .internal domains", () => {
      expect(isInternalUrl("http://api.internal")).toBe(true);
      expect(isInternalUrl("http://service.internal:8080")).toBe(true);
    });

    it("blocks .intranet domains", () => {
      expect(isInternalUrl("http://portal.intranet")).toBe(true);
    });
  });

  describe("should allow public URLs", () => {
    it("allows public websites", () => {
      expect(isInternalUrl("https://example.com")).toBe(false);
      expect(isInternalUrl("https://www.google.com")).toBe(false);
      expect(isInternalUrl("https://api.github.com/repos")).toBe(false);
    });

    it("allows public IP addresses", () => {
      expect(isInternalUrl("http://8.8.8.8")).toBe(false);
      expect(isInternalUrl("http://1.1.1.1")).toBe(false);
    });
  });

  describe("should handle invalid URLs", () => {
    it("blocks invalid URLs", () => {
      expect(isInternalUrl("not-a-url")).toBe(true);
      expect(isInternalUrl("")).toBe(true);
    });
  });
});
