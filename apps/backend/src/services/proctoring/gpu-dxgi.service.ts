/**
 * Hardware DXGI GPU Adapter Discovery & Verification Service.
 * Queries actual Windows DirectX Graphics Infrastructure (DXGI 1.1 / 1.6)
 * to enumerate physical GPU adapters, Vendor IDs, Device IDs, and LUIDs.
 *
 * Strictly adheres to hardware identity verification:
 * - NVIDIA Vendor ID: 0x10DE
 * - Intel Vendor ID:  0x8086
 * - DirectML deviceId mapping: Exact DXGI adapter ordinal matching IDXGIFactory::EnumAdapters.
 * - Zero latency heuristics. Zero hardcoded adapter names.
 */

import { execFileSync, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export interface DxgiAdapterInfo {
  ordinal: number;
  name: string;
  vendorId: string;
  deviceId: string;
  vramMb: number;
  luid: number;
  flags: number;
  isNvidia: boolean;
  isIntel: boolean;
  isSoftware: boolean;
}

export interface DxgiHardwareDiscoveryResult {
  status: "VERIFIED" | "UNVERIFIED";
  nvidiaDirectMlDeviceId: number | null;
  nvidiaAdapterName: string | null;
  nvidiaVendorId: string | null;
  nvidiaDeviceId: string | null;
  nvidiaLuid: number | null;
  nvidiaDedicatedVramMb: number | null;
  d3d12DeviceCreated?: boolean;
  d3d12AdapterLuid?: number | null;
  d3d12LuidMatch?: boolean;
  intelDirectMlDeviceId: number | null;
  intelAdapterName: string | null;
  adapters: DxgiAdapterInfo[];
  discoveryMethod: "native_dxgi_binary" | "powershell_com_fallback";
  failureReason?: string;
}

export function discoverHardwareGpuAdapters(): DxgiHardwareDiscoveryResult {
  let binaryPath = path.resolve(process.cwd(), "tools/dxgi/dxgi-enum.exe");
  let psScriptPath = path.resolve(process.cwd(), "scripts/dxgi-enum.ps1");

  if (!fs.existsSync(binaryPath) && fs.existsSync(path.resolve(process.cwd(), "../../tools/dxgi/dxgi-enum.exe"))) {
    binaryPath = path.resolve(process.cwd(), "../../tools/dxgi/dxgi-enum.exe");
  }
  if (!fs.existsSync(psScriptPath) && fs.existsSync(path.resolve(process.cwd(), "../../scripts/dxgi-enum.ps1"))) {
    psScriptPath = path.resolve(process.cwd(), "../../scripts/dxgi-enum.ps1");
  }

  const nodeExe = process.execPath;

  // 1. Primary Pathway: Native C# DXGI Enumerator Binary
  if (fs.existsSync(binaryPath)) {
    try {
      const raw = execFileSync(binaryPath, [nodeExe], {
        encoding: "utf-8",
        stdio: ["pipe", "pipe", "ignore"],
      });
      const parsed = JSON.parse(raw);

      const nvidia = (parsed.adapters as DxgiAdapterInfo[]).find((a) => a.isNvidia || a.vendorId === "0x10DE");
      const intel = (parsed.adapters as DxgiAdapterInfo[]).find((a) => a.isIntel || a.vendorId === "0x8086");

      if (nvidia) {
        return {
          status: "VERIFIED",
          nvidiaDirectMlDeviceId: nvidia.ordinal,
          nvidiaAdapterName: nvidia.name,
          nvidiaVendorId: nvidia.vendorId,
          nvidiaDeviceId: nvidia.deviceId,
          nvidiaLuid: nvidia.luid,
          nvidiaDedicatedVramMb: nvidia.vramMb,
          d3d12DeviceCreated: Boolean(parsed.d3d12DeviceCreated),
          d3d12AdapterLuid: parsed.d3d12AdapterLuid ?? nvidia.luid,
          d3d12LuidMatch: Boolean(parsed.d3d12LuidMatch),
          intelDirectMlDeviceId: intel?.ordinal ?? null,
          intelAdapterName: intel?.name ?? null,
          adapters: parsed.adapters,
          discoveryMethod: "native_dxgi_binary",
        };
      } else {
        return {
          status: "UNVERIFIED",
          nvidiaDirectMlDeviceId: null,
          nvidiaAdapterName: null,
          nvidiaVendorId: null,
          nvidiaDeviceId: null,
          nvidiaLuid: null,
          nvidiaDedicatedVramMb: null,
          intelDirectMlDeviceId: intel?.ordinal ?? null,
          intelAdapterName: intel?.name ?? null,
          adapters: parsed.adapters,
          discoveryMethod: "native_dxgi_binary",
          failureReason: "No DXGI adapter with NVIDIA Vendor ID 0x10DE detected in Windows DXGI table.",
        };
      }
    } catch (err: any) {
      console.warn(`[GPU Discovery] Native DXGI binary failed: ${err.message}. Trying PowerShell fallback...`);
    }
  }

  // 2. Secondary Fallback: PowerShell COM Automation
  if (fs.existsSync(psScriptPath)) {
    try {
      const raw = execSync(`powershell -NoProfile -ExecutionPolicy Bypass -File "${psScriptPath}"`, {
        encoding: "utf-8",
        stdio: ["pipe", "pipe", "ignore"],
      });

      const lines = raw.split(/\r?\n/).filter((l) => l.startsWith("ORDINAL:"));
      const adapters: DxgiAdapterInfo[] = lines.map((l) => {
        const parts = Object.fromEntries(
          l.split(";").map((kv) => {
            const [k, ...v] = kv.split(":");
            return [k, v.join(":")];
          })
        );
        const vendorId = parts.VENDOR || "";
        return {
          ordinal: parseInt(parts.ORDINAL, 10),
          name: parts.NAME || "Unknown",
          vendorId,
          deviceId: parts.DEVICE || "",
          vramMb: parseInt(parts.VRAM_MB || "0", 10),
          luid: parseInt(parts.LUID || "0", 10),
          flags: parseInt(parts.FLAGS || "0", 10),
          isNvidia: vendorId.toUpperCase() === "0X10DE",
          isIntel: vendorId.toUpperCase() === "0X8086",
          isSoftware: (parseInt(parts.FLAGS || "0", 10) & 2) !== 0,
        };
      });

      const nvidia = adapters.find((a) => a.isNvidia);
      const intel = adapters.find((a) => a.isIntel);

      if (nvidia) {
        return {
          status: "VERIFIED",
          nvidiaDirectMlDeviceId: nvidia.ordinal,
          nvidiaAdapterName: nvidia.name,
          nvidiaVendorId: nvidia.vendorId,
          nvidiaDeviceId: nvidia.deviceId,
          nvidiaLuid: nvidia.luid,
          nvidiaDedicatedVramMb: nvidia.vramMb,
          intelDirectMlDeviceId: intel?.ordinal ?? null,
          intelAdapterName: intel?.name ?? null,
          adapters,
          discoveryMethod: "powershell_com_fallback",
        };
      } else {
        return {
          status: "UNVERIFIED",
          nvidiaDirectMlDeviceId: null,
          nvidiaAdapterName: null,
          nvidiaVendorId: null,
          nvidiaDeviceId: null,
          nvidiaLuid: null,
          nvidiaDedicatedVramMb: null,
          intelDirectMlDeviceId: intel?.ordinal ?? null,
          intelAdapterName: intel?.name ?? null,
          adapters,
          discoveryMethod: "powershell_com_fallback",
          failureReason: "No DXGI adapter with NVIDIA Vendor ID 0x10DE found via PowerShell COM query.",
        };
      }
    } catch (psErr: any) {
      console.error(`[GPU Discovery] PowerShell fallback failed: ${psErr.message}`);
    }
  }

  return {
    status: "UNVERIFIED",
    nvidiaDirectMlDeviceId: null,
    nvidiaAdapterName: null,
    nvidiaVendorId: null,
    nvidiaDeviceId: null,
    nvidiaLuid: null,
    nvidiaDedicatedVramMb: null,
    intelDirectMlDeviceId: null,
    intelAdapterName: null,
    adapters: [],
    discoveryMethod: "native_dxgi_binary",
    failureReason: "Unable to query Windows DXGI infrastructure: neither native binary nor PowerShell script available.",
  };
}
