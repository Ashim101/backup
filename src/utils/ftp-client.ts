// import * as ftp from "basic-ftp";
// import logger from "./logger";
// import fs from "fs";
// const client = new ftp.Client();
// client.ftp.verbose = true;

// export async function uploadFileToFTP(localFilePath: string, remoteFilePath: string): Promise<void> {

//     const ftpHost = process.env.FTP_HOST;
//     const ftpUser = process.env.FTP_USER;
//     const ftpPassword = process.env.FTP_PASSWORD;

//     if (!ftpHost || !ftpUser || !ftpPassword) {
//         throw new Error("FTP credentials are not set in environment variables");
//     }
//     try {
//         await client.access({
//             host: ftpHost,
//             user: ftpUser,
//             password: ftpPassword,
//             secure: false,

//         });


//         logger.info(`Uploading ${localFilePath} to ${remoteFilePath}...`);

//         await client.ensureDir("rpa/");

//         // client.ftp.pass
//         await client.uploadFrom(localFilePath, remoteFilePath);
//         logger.info("Upload successful!");
//     } catch (error) {
//         logger.error("FTP upload failed:", error);
//         throw error;
//     } finally {
//         client.close();
//         try {
//             fs.unlinkSync(localFilePath);
//             logger.info(`Local file ${localFilePath} deleted successfully.`);
//         } catch (err) {
//             logger.warn(`Failed to delete local file ${localFilePath}:`, err);
//         }
//     }
// }



import SftpClient from "ssh2-sftp-client";
import logger from "./logger";
import fs from "fs";
import path from "path";

const sftp = new SftpClient();

export async function uploadFileToSFTP(localFilePath: string, remoteFilePath: string, outputDir?: string): Promise<void> {
    const sftpHost = process.env.SFTP_HOST;
    const sftpUser = process.env.SFTP_USER;
    const sftpPassword = process.env.SFTP_PASSWORD;
    const sftpPort = process.env.SFTP_PORT ? parseInt(process.env.SFTP_PORT) : 22;

    if (!sftpHost || !sftpUser || !sftpPassword) {
        throw new Error("SFTP credentials are not set in environment variables");
    }

    try {
        logger.info(`Connecting to SFTP server ${sftpHost}...`);

        await sftp.connect({
            host: sftpHost,
            port: sftpPort,
            username: sftpUser,
            password: sftpPassword,
            // optional: privateKey: fs.readFileSync("/path/to/key")
        });

        logger.info(`Uploading ${localFilePath} to ${remoteFilePath}...`);

        // Ensure remote directory exists
        const remoteDir = remoteFilePath.substring(0, remoteFilePath.lastIndexOf("/"));
        try {
            const exists = await sftp.exists(remoteDir);
            if (!exists) {
                await sftp.mkdir(remoteDir, true);
                logger.info(`Remote directory created: ${remoteDir}`);
            }
        } catch (err: any) {
            logger.warn(`Error ensuring remote directory: ${err?.message}`);
        }

        // Upload the file
        await sftp.put(localFilePath, remoteFilePath);
        logger.info("Upload successful!");
    } catch (error) {
        logger.error("SFTP upload failed:", error);
        throw error;
    } finally {
        await sftp.end(); // Close connection
        try {
            fs.unlinkSync(localFilePath);
            logger.info(`Local file ${localFilePath} deleted successfully.`);
        } catch (err) {
            logger.warn(`Failed to delete local file ${localFilePath}:`, err);
        }
    }
}

/**
 * Upload all files from a local folder to SFTP server
 * Optionally creates date-wise subfolder on remote server
 */
export async function uploadFolderToSFTP(
    localFolderPath: string,
    remoteBaseDirectory: string,
    createDateFolder: boolean = false
): Promise<void> {
    const sftpHost = process.env.SFTP_HOST;
    const sftpUser = process.env.SFTP_USER;
    const sftpPassword = process.env.SFTP_PASSWORD;
    const sftpPort = process.env.SFTP_PORT ? parseInt(process.env.SFTP_PORT) : 22;

    if (!sftpHost || !sftpUser || !sftpPassword) {
        throw new Error("SFTP credentials are not set in environment variables");
    }

    try {
        logger.info(`Connecting to SFTP server ${sftpHost}...`);

        await sftp.connect({
            host: sftpHost,
            port: sftpPort,
            username: sftpUser,
            password: sftpPassword,
        });

        // Determine remote directory
        let remoteDirectory = remoteBaseDirectory;

        if (createDateFolder) {
            const now = new Date();
            const dateFolder = now.toISOString().split('T')[0]; // "2025-11-25"
            remoteDirectory = `${remoteBaseDirectory}/${dateFolder}`;

            logger.info(`Creating date-wise folder: ${remoteDirectory}`);
        }

        // Ensure remote directory exists (create recursively if not)
        try {
            // Check if directory exists first
            const exists = await sftp.exists(remoteDirectory);
            if (!exists) {
                // Create all parent directories recursively
                await sftp.mkdir(remoteDirectory, true);
                logger.info(`Remote directory created: ${remoteDirectory}`);
            } else {
                logger.info(`Remote directory already exists: ${remoteDirectory}`);
            }
        } catch (err: any) {
            logger.warn(`Error ensuring remote directory: ${err?.message}`);
            // Try to create anyway
            try {
                await sftp.mkdir(remoteDirectory, true);
                logger.info(`Remote directory created on retry: ${remoteDirectory}`);
            } catch (retryErr: any) {
                logger.error(`Failed to create remote directory: ${retryErr?.message}`);
                throw retryErr;
            }
        }

        // Get all files in local folder
        const files = fs.readdirSync(localFolderPath);

        logger.info(`Uploading ${files.length} files from ${localFolderPath} to ${remoteDirectory}...`);

        // Upload each file
        for (const file of files) {
            const localFilePath = path.join(localFolderPath, file);
            const remoteFilePath = `${remoteDirectory}/${file}`;

            // Skip if it's a directory
            if (fs.statSync(localFilePath).isDirectory()) {
                continue;
            }

            logger.info(`Uploading file: ${file}`);
            await sftp.put(localFilePath, remoteFilePath);
            logger.info(`Uploaded: ${file}`);

            // Delete local file after successful upload
            try {
                fs.unlinkSync(localFilePath);
                logger.info(`Local file deleted: ${file}`);
            } catch (err) {
                logger.warn(`Failed to delete local file ${file}:`, err);
            }
        }

        logger.info("Folder upload successful!");
    } catch (error) {
        logger.error("SFTP folder upload failed:", error);
        throw error;
    } finally {
        await sftp.end();
    }
}
