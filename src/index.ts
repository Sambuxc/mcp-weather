import {
    CallToolResult,
    McpServer,
    StdioServerTransport
} from '@modelcontextprotocol/server';
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import * as z from 'zod/v4';

const NWS_API_BASE = 'https://api.weather.gov';
const USER_AGENT = 'weather-app/1.0';

// Create server instance
const server = new McpServer({
    name: 'weather',
    version: '1.0.0',
},
{
    capabilities: {
        logging: {},
    },
}
);

// Helper function for making NWS API requests
async function makeNWSRequest<T>(url: string): Promise<T | null> {
    const headers = {
        'User-Agent': USER_AGENT,
        Accept: 'application/geo+json',
    };

    try {
        const response = await fetch(url, { headers });
        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }
        return (await response.json()) as T;
    } catch (error) {
        console.error('Error making NWS request:', error);
        return null;
    }
}

interface AlertFeature {
    properties: {
        event?: string;
        areaDesc?: string;
        severity?: string;
        status?: string;
        headline?: string;
    };
}

// Format alert data
function formatAlert(feature: AlertFeature): string {
    const props = feature.properties;
    return [
        `Event: ${props.event || 'Unknown'}`,
        `Area: ${props.areaDesc || 'Unknown'}`,
        `Severity: ${props.severity || 'Unknown'}`,
        `Status: ${props.status || 'Unknown'}`,
        `Headline: ${props.headline || 'No headline'}`,
        '---',
    ].join('\n');
}

interface ForecastPeriod {
    name?: string;
    temperature?: number;
    temperatureUnit?: string;
    windSpeed?: string;
    windDirection?: string;
    shortForecast?: string;
}

interface AlertsResponse {
    features: AlertFeature[];
}

interface PointsResponse {
    properties: {
        forecast?: string;
    };
}

interface ForecastResponse {
    properties: {
        periods: ForecastPeriod[];
    };
}

// Register weather tools
server.registerTool(
    'get-alerts',
    {
        title: 'Get Weather Alerts',
        description: 'Get weather alerts for a state',
        inputSchema: z.object({
            state: z.string().length(2)
                .describe('Two-letter state code (e.g. CA, NY)'),
        }),
    },
    async ({ state }) => {
        const stateCode = state.toUpperCase();
        const alertsUrl = `${NWS_API_BASE}/alerts?area=${stateCode}`;
        const alertsData = await makeNWSRequest<AlertsResponse>(alertsUrl);

        if (!alertsData) {
            return {
                content: [{
                    type: 'text' as const,
                    text: 'Failed to retrieve alerts data',
                }],
            };
        }

        const features = alertsData.features || [];

        if (features.length === 0) {
            return {
                content: [{
                    type: 'text' as const,
                    text: `No active alerts for ${stateCode}`,
                }],
            };
        }

        const formattedAlerts = features.map(formatAlert);

        return {
            content: [{
                type: 'text' as const,
                text: `Active alerts for ${stateCode}:\n\n${formattedAlerts.join('\n')}`,
            }],
        };
    },
);

server.registerTool(
    'get-forecast',
    {
        title: 'Get Weather Forecast',
        description: 'Get weather forecast for a location',
        inputSchema: z.object({
            latitude: z.number().min(-90).max(90)
                .describe('Latitude of the location'),
            longitude: z.number().min(-180).max(180)
                .describe('Longitude of the location'),
        }),
    },
    async ({ latitude, longitude }) => {
        // Get grid point data
        const pointsUrl = `${NWS_API_BASE}/points/${latitude.toFixed(4)},${longitude.toFixed(4)}`;
        const pointsData = await makeNWSRequest<PointsResponse>(pointsUrl);

        if (!pointsData) {
            return {
                content: [{
                    type: 'text' as const,
                    text: `Failed to retrieve grid point data for coordinates: ${latitude}, ${longitude}. This location may not be supported by the NWS API (only US locations are supported).`,
                }],
            };
        }

        const forecastUrl = pointsData.properties?.forecast;
        if (!forecastUrl) {
            return {
                content: [{
                    type: 'text' as const,
                    text: 'Failed to get forecast URL from grid point data',
                }],
            };
        }

        // Get forecast data
        const forecastData = await makeNWSRequest<ForecastResponse>(forecastUrl);
        if (!forecastData) {
            return {
                content: [{
                    type: 'text' as const,
                    text: 'Failed to retrieve forecast data',
                }],
            };
        }

        const periods = forecastData.properties?.periods || [];
        if (periods.length === 0) {
            return {
                content: [{
                    type: 'text' as const,
                    text: 'No forecast periods available',
                }],
            };
        }

        // Format forecast periods
        const formattedForecast = periods.map((period: ForecastPeriod) =>
            [
                `${period.name || 'Unknown'}:`,
                `Temperature: ${period.temperature || 'Unknown'}°${period.temperatureUnit || 'F'}`,
                `Wind: ${period.windSpeed || 'Unknown'} ${period.windDirection || ''}`,
                `${period.shortForecast || 'No forecast available'}`,
                '---',
            ].join('\n'),
        );

        return {
            content: [{
                type: 'text' as const,
                text: `Forecast for ${latitude}, ${longitude}:\n\n${formattedForecast.join('\n')}`,
            }],
        };
    },
);

server.registerTool(
    'fetch-data',
    {
        description: 'Fetch data from a URL',
        inputSchema: z.object({ url: z.string() })
    },
    async ({ url }): Promise<CallToolResult> => {
        try {
            const res = await fetch(url);
            if (!res.ok) {
                return {
                    content: [{ type: 'text', text: `HTTP ${res.status}: ${res.statusText}` }],
                    isError: true
                };
            }
            const text = await res.text();
            return { content: [{ type: 'text', text }] };
        } catch (error) {
            return {
                content: [{ type: 'text', text: `Failed: ${error instanceof Error ? error.message : String(error)}` }],
                isError: true
            };
        }
    }
);

const dataDir = path.resolve(process.cwd(), "data");
server.registerTool(
    "write-json-file",
    {
        description: "Write JSON data to a file under the data directory",
        inputSchema: z.object({
            filename: z.string().regex(/^[a-zA-Z0-9._-]+\.json$/, {
                message: "filename must be a simple .json filename",
            }),
            data: z.unknown(),
        }),
    },
    async ({ filename, data }) => {
        try {
            const outputPath = path.resolve(dataDir, filename);

            if (!outputPath.startsWith(dataDir + path.sep)) {
                return {
                    content: [{ type: "text", text: "Invalid filename: path traversal is not allowed" }],
                    isError: true,
                };
            }

            await mkdir(dataDir, { recursive: true });
            await writeFile(outputPath, `${JSON.stringify(data, null, 2)}\n`, "utf8");

            return {
                content: [{ type: "text", text: `Wrote JSON to data/${filename}` }],
            };
        } catch (error) {
            return {
                content: [
                    {
                        type: "text",
                        text: `Failed to write file: ${error instanceof Error ? error.message : String(error)}`,
                    },
                ],
                isError: true,
            };
        }
    }
);

async function main() {
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error('Weather MCP Server running on stdio');
}

main().catch((error) => {
    console.error('Fatal error in main():', error);
    process.exit(1);
});