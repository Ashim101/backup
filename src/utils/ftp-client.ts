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

const sftp = new SftpClient();

export async function uploadFileToSFTP(localFilePath: string, remoteFilePath: string): Promise<void> {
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
        // const remoteDir = remoteFilePath.substring(0, remoteFilePath.lastIndexOf("/"));
        // try {
        //     await sftp.mkdir(remoteDir, true);
        // } catch (err) {
        //     logger.warn(`Remote directory ${remoteDir} may already exist:`, err);
        // }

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
