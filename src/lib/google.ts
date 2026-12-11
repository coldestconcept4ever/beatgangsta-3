import "dotenv/config";
import { drive } from "@googleapis/drive";
import { OAuth2Client } from "google-auth-library";

let googleInstance: {
  drive: typeof drive;
  auth: { OAuth2: typeof OAuth2Client };
} | null = null;

/**
 * Lightweight drop-in replacement for the 191 MB `googleapis` mega-bundle.
 * Exposes only the Google Drive v3 client and OAuth2 client actually used by server.ts,
 * keeping Vercel serverless function bundles well under the 250 MB limit.
 */
export async function getGoogle() {
  if (!googleInstance) {
    googleInstance = {
      drive,
      auth: {
        OAuth2: OAuth2Client,
      },
    };
  }
  return googleInstance;
}
