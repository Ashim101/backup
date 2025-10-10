import winston from "winston";

const logger = winston.createLogger({
    level: "info", // default log level
    format: winston.format.combine(
        winston.format.timestamp(), // adds timestamp field
        winston.format.errors({ stack: true }), // include stack trace if error
        winston.format.splat(), // support string interpolation
        winston.format.json() // outputs JSON
    ),
    transports: [
        new winston.transports.Console() // logs only to console
    ]
});

export default logger;
