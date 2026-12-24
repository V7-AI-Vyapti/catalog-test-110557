import { bulk_insert_entity_records, getEntityWithName } from '@vyapti/core';
import type { DataSource } from 'typeorm';
import type { FunctionDefinition } from '../types.js';

const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'] as const;

type HttpMethod = (typeof HTTP_METHODS)[number];

type FieldMapping = {
    source: string;
    target: string;
};

export const httpRequestDefinition = {
    function_name: 'http_request',
    function_description:
        'Call an external HTTP API and return the parsed response.',
    is_async: true,
    function_attributes: [
        {
            attribute_name: 'url',
            attribute_data_type: 'string',
            order: 1,
        },
        {
            attribute_name: 'method',
            attribute_data_type: 'string',
            order: 2,
        },
        {
            attribute_name: 'headers',
            attribute_data_type: 'object',
            order: 3,
            required: false,
        },
        {
            attribute_name: 'body',
            attribute_data_type: 'object',
            order: 4,
            required: false,
        },
    ],
    function_returns: [
        {
            attribute_name: 'response',
            attribute_data_type: 'object',
            order: 1,
        },
    ],
} satisfies FunctionDefinition;

export const upsertEntityRecordsDefinition = {
    function_name: 'upsert_entity_records',
    function_description:
        'Insert or upsert records into an entity. Optional row_mapping renames source fields onto entity fields. Without conflict_fields the rows are inserted.',
    is_async: true,
    function_attributes: [
        {
            attribute_name: 'entity_name',
            attribute_data_type: 'string',
            order: 1,
        },
        {
            attribute_name: 'dataSource',
            attribute_data_type: 'object',
            order: 2,
        },
        {
            attribute_name: 'records',
            attribute_data_type: 'object',
            order: 3,
        },
        {
            attribute_name: 'conflict_fields',
            attribute_data_type: 'object',
            order: 4,
            required: false,
        },
        {
            attribute_name: 'row_mapping',
            attribute_data_type: 'object',
            order: 5,
            required: false,
        },
    ],
    function_returns: [
        {
            attribute_name: 'written_count',
            attribute_data_type: 'number',
            order: 1,
        },
    ],
} satisfies FunctionDefinition;

export async function http_request(args: {
    url: string;
    method: string;
    headers?: unknown;
    body?: unknown;
}): Promise<unknown> {
    const method = readHttpMethod(args.method);
    const headers = readHeaders(args.headers);
    const requestInit: RequestInit = { method, headers };

    if (method !== 'GET' && method !== 'HEAD' && args.body !== undefined) {
        headers['content-type'] = headers['content-type'] ?? 'application/json';
        requestInit.body =
            typeof args.body === 'string' ? args.body : JSON.stringify(args.body);
    }

    const response = await fetch(args.url, requestInit);
    if (!response.ok) {
        throw new Error(
            `http_request failed with status ${response.status} for ${method} ${args.url}`,
        );
    }

    if (response.status === 204) {
        return null;
    }

    const text = await response.text();
    if (text.length === 0) {
        return null;
    }

    const contentType = response.headers.get('content-type') ?? '';
    if (contentType.includes('json') || text.startsWith('{') || text.startsWith('[')) {
        return JSON.parse(text) as unknown;
    }

    return { text };
}

export async function upsert_entity_records(args: {
    entity_name: string;
    dataSource: DataSource;
    records: unknown;
    conflict_fields?: unknown;
    row_mapping?: unknown;
}): Promise<number> {
    const rows = mapRows({
        records: args.records,
        rowMapping: readFieldMappings(args.row_mapping),
    });
    if (rows.length === 0) {
        return 0;
    }

    const conflictFields = readConflictFields(args.conflict_fields);
    if (conflictFields.length === 0) {
        await bulk_insert_entity_records({
            entityName: args.entity_name,
            dataSource: args.dataSource,
            data: rows,
        });
        return rows.length;
    }

    const entityModel = getEntityWithName(args.entity_name, args.dataSource);
    await entityModel.upsertMany(rows, conflictFields);
    return rows.length;
}

export function executeHttpRequest(
    args: Record<string, unknown>,
): Promise<unknown> {
    return http_request({
        url: String(args.url),
        method: String(args.method),
        headers: args.headers,
        body: args.body,
    });
}

export function executeUpsertEntityRecords(
    args: Record<string, unknown>,
): Promise<number> {
    return upsert_entity_records({
        entity_name: String(args.entity_name),
        dataSource: args.dataSource as DataSource,
        records: args.records,
        conflict_fields: args.conflict_fields,
        row_mapping: args.row_mapping,
    });
}

function readHttpMethod(value: string): HttpMethod {
    const normalized = value.trim().toUpperCase();
    for (const method of HTTP_METHODS) {
        if (method === normalized) {
            return method;
        }
    }
    throw new Error(`http_request method must be one of ${HTTP_METHODS.join(', ')}`);
}

function readHeaders(value: unknown): Record<string, string> {
    const record = readRecord(value);
    if (!record) {
        return {};
    }

    const headers: Record<string, string> = {};
    for (const [key, headerValue] of Object.entries(record)) {
        if (typeof headerValue === 'string') {
            headers[key.toLowerCase()] = headerValue;
        }
    }
    return headers;
}

function readConflictFields(value: unknown): string[] {
    if (typeof value === 'string') {
        return splitCsv(value);
    }
    if (!Array.isArray(value)) {
        return [];
    }

    const fields: string[] = [];
    for (const item of value) {
        if (typeof item === 'string' && item.trim().length > 0) {
            fields.push(item.trim());
        }
    }
    return fields;
}

function splitCsv(value: string): string[] {
    const fields: string[] = [];
    for (const part of value.split(',')) {
        const trimmed = part.trim();
        if (trimmed.length > 0) {
            fields.push(trimmed);
        }
    }
    return fields;
}

function readFieldMappings(value: unknown): FieldMapping[] {
    const items = Array.isArray(value) ? value : readJsonArray(value);
    const mappings: FieldMapping[] = [];
    for (const item of items) {
        const record = readRecord(item);
        if (!record) {
            continue;
        }
        if (typeof record.source !== 'string' || typeof record.target !== 'string') {
            continue;
        }
        mappings.push({ source: record.source, target: record.target });
    }
    return mappings;
}

function readJsonArray(value: unknown): unknown[] {
    if (typeof value !== 'string' || value.trim().length === 0) {
        return [];
    }
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? parsed : [];
}

function mapRows(args: {
    records: unknown;
    rowMapping: FieldMapping[];
}): Array<Record<string, unknown>> {
    const sourceRows = Array.isArray(args.records) ? args.records : [args.records];
    const rows: Array<Record<string, unknown>> = [];

    for (const sourceRow of sourceRows) {
        const record = readRecord(sourceRow);
        if (!record) {
            continue;
        }
        if (args.rowMapping.length === 0) {
            rows.push(record);
            continue;
        }
        rows.push(applyMapping(record, args.rowMapping));
    }

    return rows;
}

function applyMapping(
    record: Record<string, unknown>,
    rowMapping: FieldMapping[],
): Record<string, unknown> {
    const mapped: Record<string, unknown> = {};
    for (const mapping of rowMapping) {
        mapped[mapping.target] = readPath(record, mapping.source);
    }
    return mapped;
}

function readPath(value: unknown, path: string): unknown {
    let current = value;
    for (const part of path.split('.')) {
        const record = readRecord(current);
        if (!record) {
            return undefined;
        }
        current = record[part];
    }
    return current;
}

function readRecord(value: unknown): Record<string, unknown> | null {
    if (typeof value === 'string' && value.trim().startsWith('{')) {
        return readRecord(JSON.parse(value));
    }
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        return null;
    }
    return value as Record<string, unknown>;
}
