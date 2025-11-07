import * as ftp from "basic-ftp";
import logger from "./logger";
import fs from "fs";
const client = new ftp.Client();
client.ftp.verbose = true;

export async function uploadFileToFTP(localFilePath: string, remoteFilePath: string): Promise<void> {

    const ftpHost = process.env.FTP_HOST;
    const ftpUser = process.env.FTP_USER;
    const ftpPassword = process.env.FTP_PASSWORD;

    if (!ftpHost || !ftpUser || !ftpPassword) {
        throw new Error("FTP credentials are not set in environment variables");
    }
    try {
        await client.access({
            host: ftpHost,
            user: ftpUser,
            password: ftpPassword,
            secure: false,

        });


        logger.info(`Uploading ${localFilePath} to ${remoteFilePath}...`);

        await client.ensureDir("rpa/");

        // client.ftp.pass
        await client.uploadFrom(localFilePath, remoteFilePath);
        logger.info("Upload successful!");
    } catch (error) {
        logger.error("FTP upload failed:", error);
        throw error;
    } finally {
        client.close();
        try {
            fs.unlinkSync(localFilePath);
            logger.info(`Local file ${localFilePath} deleted successfully.`);
        } catch (err) {
            logger.warn(`Failed to delete local file ${localFilePath}:`, err);
        }
    }
}
