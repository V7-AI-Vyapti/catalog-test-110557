import { getEntityWithName } from '@vyapti/core';
import { fetch_entity_records } from '@vyapti/core/entity-ingest-tool-utils';
import type { DataSource } from 'typeorm';
import type { FunctionDefinition } from '../types.js';
import {
    analyse_skill_gap,
    attach_foreign_key,
    build_dependent_pathways,
    build_opportunity_from_pathway,
    build_pathway_from_gap,
    build_pathway_steps,
    build_skill_passport,
    score_psychometric_assessment,
} from './vridhi_career_functions.js';

type Row = Record<string, unknown>;

const RECORDS_RETURN = [
    {
        attribute_name: 'records',
        attribute_data_type: 'object[]',
        order: 1,
    },
];

const ROLE_REQUIREMENTS = JSON.stringify({
    career_growth: {
        level: 'moderate',
        target_role: 'Senior skilled trade',
        missing_skills: ['supervision', 'blueprint reading'],
    },
    better_job: {
        level: 'zero',
        target_role: 'Employment in the current trade',
        missing_skills: [],
    },
    career_change: {
        level: 'significant',
        target_role: 'A new trade',
        missing_skills: ['new-trade foundation', 'bridge training'],
    },
});

function isRow(value: unknown): value is Row {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readText(row: Row, key: string): string {
    const value = row[key];

    if (typeof value === 'string') {
        return value.trim();
    }

    if (typeof value === 'number' || typeof value === 'boolean') {
        return String(value);
    }

    return '';
}

function readId(row: Row, key: string): number {
    const value = row[key];
    const parsed = typeof value === 'number' ? value : Number(value);

    if (!Number.isFinite(parsed)) {
        return 0;
    }

    return Math.trunc(parsed);
}

function phoneKey(value: unknown): string {
    const digits = String(value ?? '').replace(/\D/g, '');

    return digits.slice(-10);
}

function toRow(value: unknown): Row {
    return JSON.parse(JSON.stringify(value)) as Row;
}

async function loadRows(
    dataSource: DataSource,
    entityName: string,
): Promise<Row[]> {
    return fetch_entity_records({
        entity_name: entityName,
        dataSource,
        limit: 5000,
    });
}

async function loadLinked(
    dataSource: DataSource,
    entityName: string,
    keyField: string,
    foreignKeyField: string,
): Promise<Row[]> {
    return attach_foreign_key({
        records: await loadRows(dataSource, entityName),
        entity_name: entityName,
        dataSource,
        key_field: keyField,
        foreign_key_field: foreignKeyField,
    });
}

async function createRow(
    dataSource: DataSource,
    entityName: string,
    data: Row,
): Promise<Row> {
    const model = getEntityWithName(entityName, dataSource);
    const saved = await model.createOne(data);

    return toRow(saved);
}

async function updateRow(
    dataSource: DataSource,
    entityName: string,
    id: number,
    patch: Row,
): Promise<void> {
    const model = getEntityWithName(entityName, dataSource);

    await model.updateByPk(id, patch);
}

async function deleteRow(
    dataSource: DataSource,
    entityName: string,
    id: number,
): Promise<void> {
    const model = getEntityWithName(entityName, dataSource);

    await model.deleteByPk(id);
}

function rowsForWorker(rows: Row[], workerId: number): Row[] {
    const matched: Row[] = [];

    for (const row of rows) {
        if (readId(row, 'worker_id') === workerId) {
            matched.push(row);
        }
    }

    return matched;
}

function rowById(rows: Row[], key: string, id: number): Row | undefined {
    for (const row of rows) {
        if (readId(row, key) === id) {
            return row;
        }
    }

    return undefined;
}

export const findWorkerByPhoneDefinition: FunctionDefinition = {
    function_name: 'find_worker_by_phone',
    function_description:
        'Find a worker by the last 10 digits of the phone number.',
    function_attributes: [
        { attribute_name: 'workers', attribute_data_type: 'object[]', order: 1 },
        { attribute_name: 'phone', attribute_data_type: 'string', order: 2 },
    ],
    function_returns: RECORDS_RETURN,
    is_async: false,
};

export function find_worker_by_phone(args: {
    workers?: Row[];
    phone: unknown;
}): Row[] {
    const key = phoneKey(args.phone);

    if (key.length !== 10) {
        throw new Error('find_worker_by_phone requires a 10 digit phone');
    }

    const matches: Row[] = [];
    const workers = Array.isArray(args.workers) ? args.workers : [];

    for (const worker of workers) {
        if (!isRow(worker)) {
            continue;
        }

        if (phoneKey(worker.phone) === key) {
            matches.push(worker);
        }
    }

    return matches;
}

export const saveWorkerAssessmentScoreDefinition: FunctionDefinition = {
    function_name: 'save_worker_assessment_score',
    function_description:
        'Store one worker psychometric test and return its score.',
    function_attributes: [
        { attribute_name: 'dataSource', attribute_data_type: 'object', order: 1 },
        { attribute_name: 'worker_id', attribute_data_type: 'number', order: 2 },
        { attribute_name: 'answers', attribute_data_type: 'string', order: 3 },
    ],
    function_returns: RECORDS_RETURN,
    is_async: true,
};

export async function save_worker_assessment_score(args: {
    dataSource: DataSource;
    worker_id: unknown;
    answers: unknown;
}): Promise<Row[]> {
    const workerId = readId({ worker_id: args.worker_id }, 'worker_id');
    const answers = readText({ answers: args.answers }, 'answers');
    const assessment = await createRow(args.dataSource, 'worker_assessment', {
        worker_id: workerId,
        answers,
    });
    const scored = score_psychometric_assessment({
        records: [assessment],
        owner_id_field: 'worker_id',
        assessment_id_field: 'worker_assessment_id',
    });
    const result = await createRow(
        args.dataSource,
        'worker_assessment_result',
        scored[0] ?? {},
    );

    return [result];
}

export const resetWorkerAssessmentDefinition: FunctionDefinition = {
    function_name: 'reset_worker_assessment',
    function_description:
        'Delete one worker psychometric test and its score. The passport and pathways stay.',
    function_attributes: [
        { attribute_name: 'dataSource', attribute_data_type: 'object', order: 1 },
        { attribute_name: 'worker_id', attribute_data_type: 'number', order: 2 },
    ],
    function_returns: RECORDS_RETURN,
    is_async: true,
};

export async function reset_worker_assessment(args: {
    dataSource: DataSource;
    worker_id: unknown;
}): Promise<Row[]> {
    const workerId = readId({ worker_id: args.worker_id }, 'worker_id');
    const worker = rowById(
        await loadRows(args.dataSource, 'worker'),
        'worker_id',
        workerId,
    );

    if (!worker) {
        throw new Error(
            `reset_worker_assessment found no worker_id=${workerId}`,
        );
    }

    const results = rowsForWorker(
        await loadLinked(
            args.dataSource,
            'worker_assessment_result',
            'worker_assessment_result_id',
            'worker_id',
        ),
        workerId,
    );
    const assessments = rowsForWorker(
        await loadLinked(
            args.dataSource,
            'worker_assessment',
            'worker_assessment_id',
            'worker_id',
        ),
        workerId,
    );
    const resultIds = new Set<number>();

    for (const result of results) {
        const resultId = readId(result, 'worker_assessment_result_id');

        if (resultId > 0) {
            resultIds.add(resultId);
        }
    }

    const pathways = await loadLinked(
        args.dataSource,
        'worker_pathway',
        'worker_pathway_id',
        'worker_assessment_result_id',
    );

    for (const pathway of pathways) {
        const resultId = readId(pathway, 'worker_assessment_result_id');

        if (!resultIds.has(resultId)) {
            continue;
        }

        await updateRow(
            args.dataSource,
            'worker_pathway',
            readId(pathway, 'worker_pathway_id'),
            { worker_assessment_result_id: null },
        );
    }

    for (const result of results) {
        await deleteRow(
            args.dataSource,
            'worker_assessment_result',
            readId(result, 'worker_assessment_result_id'),
        );
    }

    for (const assessment of assessments) {
        await deleteRow(
            args.dataSource,
            'worker_assessment',
            readId(assessment, 'worker_assessment_id'),
        );
    }

    return [
        {
            worker_id: workerId,
            removed_assessments: assessments.length,
            removed_results: results.length,
        },
    ];
}

export const scoreSavedWorkerAssessmentDefinition: FunctionDefinition = {
    function_name: 'score_saved_worker_assessment',
    function_description:
        'Score one worker from the psychometric answers already saved. Other workers are left alone.',
    function_attributes: [
        { attribute_name: 'dataSource', attribute_data_type: 'object', order: 1 },
        { attribute_name: 'worker_id', attribute_data_type: 'number', order: 2 },
    ],
    function_returns: RECORDS_RETURN,
    is_async: true,
};

function latestResult(rows: Row[]): Row | undefined {
    let latest: Row | undefined;

    for (const row of rows) {
        if (
            !latest ||
            readId(row, 'worker_assessment_result_id') >
                readId(latest, 'worker_assessment_result_id')
        ) {
            latest = row;
        }
    }

    return latest;
}

export async function score_saved_worker_assessment(args: {
    dataSource: DataSource;
    worker_id: unknown;
}): Promise<Row[]> {
    const workerId = readId({ worker_id: args.worker_id }, 'worker_id');
    const worker = rowById(
        await loadRows(args.dataSource, 'worker'),
        'worker_id',
        workerId,
    );

    if (!worker) {
        throw new Error(
            `score_saved_worker_assessment found no worker_id=${workerId}`,
        );
    }

    const assessments = rowsForWorker(
        await loadLinked(
            args.dataSource,
            'worker_assessment',
            'worker_assessment_id',
            'worker_id',
        ),
        workerId,
    );

    if (assessments.length === 0) {
        throw new Error(
            `score_saved_worker_assessment found no answers for worker_id=${workerId}`,
        );
    }

    const storedResults = rowsForWorker(
        await attach_foreign_key({
            records: await loadLinked(
                args.dataSource,
                'worker_assessment_result',
                'worker_assessment_result_id',
                'worker_id',
            ),
            entity_name: 'worker_assessment_result',
            dataSource: args.dataSource,
            key_field: 'worker_assessment_result_id',
            foreign_key_field: 'worker_assessment_id',
        }),
        workerId,
    );
    const scoredAssessmentIds = new Set<number>();

    for (const result of storedResults) {
        const assessmentId = readId(result, 'worker_assessment_id');

        if (assessmentId > 0) {
            scoredAssessmentIds.add(assessmentId);
        }
    }

    const pending: Row[] = [];

    for (const assessment of assessments) {
        if (
            scoredAssessmentIds.has(readId(assessment, 'worker_assessment_id'))
        ) {
            continue;
        }

        pending.push(assessment);
    }

    if (pending.length === 0) {
        const existing = latestResult(storedResults);

        return existing ? [existing] : [];
    }

    const scored = score_psychometric_assessment({
        records: pending,
        owner_id_field: 'worker_id',
        assessment_id_field: 'worker_assessment_id',
    });
    const created: Row[] = [];

    for (const row of scored) {
        created.push(
            await createRow(args.dataSource, 'worker_assessment_result', row),
        );
    }

    const newest = latestResult(created);

    return newest ? [newest] : [];
}

export const buildOneWorkerPathwayDefinition: FunctionDefinition = {
    function_name: 'build_one_worker_pathway',
    function_description:
        'Build the passport, gap, pathway, and steps for one worker. nsqf_qualification_id picks that pack.',
    function_attributes: [
        { attribute_name: 'dataSource', attribute_data_type: 'object', order: 1 },
        { attribute_name: 'worker_id', attribute_data_type: 'number', order: 2 },
        { attribute_name: 'goal', attribute_data_type: 'string', order: 3 },
        {
            attribute_name: 'nsqf_qualification_id',
            attribute_data_type: 'number',
            order: 4,
            required: false,
        },
    ],
    function_returns: RECORDS_RETURN,
    is_async: true,
};

export async function build_one_worker_pathway(args: {
    dataSource: DataSource;
    worker_id: unknown;
    goal: unknown;
    nsqf_qualification_id?: unknown;
}): Promise<Row[]> {
    const workerId = readId({ worker_id: args.worker_id }, 'worker_id');
    const goalName = readText({ goal: args.goal }, 'goal');
    const qualificationId = readId(
        { nsqf_qualification_id: args.nsqf_qualification_id },
        'nsqf_qualification_id',
    );
    const workers = await loadRows(args.dataSource, 'worker');
    const worker = rowById(workers, 'worker_id', workerId);

    if (!worker) {
        throw new Error(
            `build_one_worker_pathway found no worker_id=${workerId}`,
        );
    }

    const skills = await loadRows(args.dataSource, 'skill');
    const experiences = rowsForWorker(
        await loadLinked(
            args.dataSource,
            'experience',
            'experience_id',
            'worker_id',
        ),
        workerId,
    );
    const qualifications = rowsForWorker(
        await loadLinked(
            args.dataSource,
            'qualification',
            'qualification_id',
            'worker_id',
        ),
        workerId,
    );
    const passports = await loadLinked(
        args.dataSource,
        'skill_passport',
        'skill_passport_id',
        'worker_id',
    );
    let passport = rowById(passports, 'worker_id', workerId);

    if (!passport) {
        const built = build_skill_passport({
            records: [worker],
            skills,
            experiences,
            qualifications,
        });
        passport = await createRow(
            args.dataSource,
            'skill_passport',
            built[0] ?? {},
        );
    }

    const storedGoal = await createRow(args.dataSource, 'career_goal', {
        worker_id: workerId,
        goal: goalName,
    });
    const goal = {
        ...storedGoal,
        nsqf_qualification_id: qualificationId,
    };
    const gaps = analyse_skill_gap({
        goals: [goal],
        passports: [passport],
        role_requirements: ROLE_REQUIREMENTS,
    });
    const gap = await createRow(args.dataSource, 'skill_gap', gaps[0] ?? {});
    const assessmentResults = rowsForWorker(
        await loadLinked(
            args.dataSource,
            'worker_assessment_result',
            'worker_assessment_result_id',
            'worker_id',
        ),
        workerId,
    );

    if (assessmentResults.length === 0) {
        throw new Error(
            `build_one_worker_pathway found no psychometric result for worker_id=${workerId}`,
        );
    }

    const nsqf = await loadRows(args.dataSource, 'nsqf_qualification');
    const counsellors = await loadRows(args.dataSource, 'counsellor');
    const planned = build_pathway_from_gap({
        records: [gap],
        qualifications: nsqf,
        counsellors,
        assessment_results: assessmentResults,
        goals: [goal],
    });
    const pathway = await createRow(
        args.dataSource,
        'worker_pathway',
        planned[0] ?? {},
    );
    const steps = build_pathway_steps({
        records: [pathway],
        parent_id_field: 'worker_pathway_id',
    });

    for (const step of steps) {
        await createRow(args.dataSource, 'worker_pathway_step', step);
    }

    return [{ ...pathway, steps }];
}

export const readWorkerCareerDefinition: FunctionDefinition = {
    function_name: 'read_worker_career',
    function_description:
        'Return one worker passport, goals, gaps, pathways, and latest psychometric result.',
    function_attributes: [
        { attribute_name: 'dataSource', attribute_data_type: 'object', order: 1 },
        { attribute_name: 'worker_id', attribute_data_type: 'number', order: 2 },
    ],
    function_returns: RECORDS_RETURN,
    is_async: true,
};

export async function read_worker_career(args: {
    dataSource: DataSource;
    worker_id: unknown;
}): Promise<Row[]> {
    const workerId = readId({ worker_id: args.worker_id }, 'worker_id');
    const worker = rowById(
        await loadRows(args.dataSource, 'worker'),
        'worker_id',
        workerId,
    );

    if (!worker) {
        throw new Error(`read_worker_career found no worker_id=${workerId}`);
    }

    const pathways = rowsForWorker(
        await loadLinked(
            args.dataSource,
            'worker_pathway',
            'worker_pathway_id',
            'worker_id',
        ),
        workerId,
    );
    const allSteps = await loadLinked(
        args.dataSource,
        'worker_pathway_step',
        'worker_pathway_step_id',
        'worker_pathway_id',
    );
    const steps: Row[] = [];

    for (const step of allSteps) {
        for (const pathway of pathways) {
            if (
                readId(step, 'worker_pathway_id') ===
                readId(pathway, 'worker_pathway_id')
            ) {
                steps.push(step);
            }
        }
    }

    const results = rowsForWorker(
        await loadLinked(
            args.dataSource,
            'worker_assessment_result',
            'worker_assessment_result_id',
            'worker_id',
        ),
        workerId,
    );
    let latestResult: Row | undefined;

    for (const result of results) {
        if (
            !latestResult ||
            readId(result, 'worker_assessment_result_id') >
                readId(latestResult, 'worker_assessment_result_id')
        ) {
            latestResult = result;
        }
    }

    return [
        {
            worker,
            passport:
                rowById(
                    await loadLinked(
                        args.dataSource,
                        'skill_passport',
                        'skill_passport_id',
                        'worker_id',
                    ),
                    'worker_id',
                    workerId,
                ) ?? null,
            goals: rowsForWorker(
                await loadLinked(
                    args.dataSource,
                    'career_goal',
                    'career_goal_id',
                    'worker_id',
                ),
                workerId,
            ),
            gaps: rowsForWorker(
                await loadLinked(
                    args.dataSource,
                    'skill_gap',
                    'skill_gap_id',
                    'worker_id',
                ),
                workerId,
            ),
            pathways,
            steps,
            assessment_result: latestResult ?? null,
        },
    ];
}

export const saveDependentAssessmentDefinition: FunctionDefinition = {
    function_name: 'save_dependent_assessment',
    function_description:
        'Store one dependent test, score it, and build the three pathways with steps.',
    function_attributes: [
        { attribute_name: 'dataSource', attribute_data_type: 'object', order: 1 },
        {
            attribute_name: 'dependent_id',
            attribute_data_type: 'number',
            order: 2,
        },
        { attribute_name: 'answers', attribute_data_type: 'string', order: 3 },
    ],
    function_returns: RECORDS_RETURN,
    is_async: true,
};

export async function save_dependent_assessment(args: {
    dataSource: DataSource;
    dependent_id: unknown;
    answers: unknown;
}): Promise<Row[]> {
    const dependentId = readId({ dependent_id: args.dependent_id }, 'dependent_id');
    const answers = readText({ answers: args.answers }, 'answers');
    const assessment = await createRow(args.dataSource, 'assessment', {
        dependent_id: dependentId,
        answers,
    });
    const scored = score_psychometric_assessment({
        records: [assessment],
    });
    const result = await createRow(
        args.dataSource,
        'assessment_result',
        scored[0] ?? {},
    );
    const pathways = build_dependent_pathways({
        records: [result],
        qualifications: await loadRows(args.dataSource, 'nsqf_qualification'),
        counsellors: await loadRows(args.dataSource, 'counsellor'),
        dependents: await loadLinked(
            args.dataSource,
            'dependent',
            'dependent_id',
            'worker_id',
        ),
        workers: await loadRows(args.dataSource, 'worker'),
    });
    const saved: Row[] = [];

    for (const pathway of pathways) {
        const stored = await createRow(
            args.dataSource,
            'dependent_pathway',
            pathway,
        );
        const steps = build_pathway_steps({
            records: [stored],
            parent_id_field: 'dependent_pathway_id',
        });

        for (const step of steps) {
            await createRow(args.dataSource, 'dependent_pathway_step', step);
        }

        saved.push({ ...stored, steps });
    }

    return saved;
}

export const chooseDependentPathwayDefinition: FunctionDefinition = {
    function_name: 'choose_dependent_pathway',
    function_description:
        'Mark one dependent pathway kind as chosen and clear the others.',
    function_attributes: [
        { attribute_name: 'dataSource', attribute_data_type: 'object', order: 1 },
        {
            attribute_name: 'dependent_id',
            attribute_data_type: 'number',
            order: 2,
        },
        {
            attribute_name: 'pathway_kind',
            attribute_data_type: 'string',
            order: 3,
        },
    ],
    function_returns: RECORDS_RETURN,
    is_async: true,
};

export async function choose_dependent_pathway(args: {
    dataSource: DataSource;
    dependent_id: unknown;
    pathway_kind: unknown;
}): Promise<Row[]> {
    const dependentId = readId({ dependent_id: args.dependent_id }, 'dependent_id');
    const pathwayKind = readText({ pathway_kind: args.pathway_kind }, 'pathway_kind');
    const pathways = await loadLinked(
        args.dataSource,
        'dependent_pathway',
        'dependent_pathway_id',
        'dependent_id',
    );
    let chosen: Row | undefined;

    for (const pathway of pathways) {
        if (readId(pathway, 'dependent_id') !== dependentId) {
            continue;
        }

        const isChosen = readText(pathway, 'pathway_kind') === pathwayKind;

        await updateRow(
            args.dataSource,
            'dependent_pathway',
            readId(pathway, 'dependent_pathway_id'),
            { chosen: isChosen },
        );

        if (isChosen) {
            chosen = { ...pathway, chosen: true };
        }
    }

    if (!chosen) {
        throw new Error(
            `choose_dependent_pathway found no ${pathwayKind} pathway for dependent_id=${dependentId}`,
        );
    }

    return [chosen];
}

export const readCounsellorCaseloadDefinition: FunctionDefinition = {
    function_name: 'read_counsellor_caseload',
    function_description:
        'Return worker and dependent pathways assigned to one counsellor.',
    function_attributes: [
        { attribute_name: 'dataSource', attribute_data_type: 'object', order: 1 },
        {
            attribute_name: 'counsellor_id',
            attribute_data_type: 'number',
            order: 2,
        },
    ],
    function_returns: RECORDS_RETURN,
    is_async: true,
};

export async function read_counsellor_caseload(args: {
    dataSource: DataSource;
    counsellor_id: unknown;
}): Promise<Row[]> {
    const counsellorId = readId(
        { counsellor_id: args.counsellor_id },
        'counsellor_id',
    );
    const caseload: Row[] = [];
    const workerPathways = await loadRows(args.dataSource, 'worker_pathway');

    for (const pathway of workerPathways) {
        if (readId(pathway, 'counsellor_id') === counsellorId) {
            caseload.push({ ...pathway, person: 'worker' });
        }
    }

    const dependentPathways = await loadRows(
        args.dataSource,
        'dependent_pathway',
    );

    for (const pathway of dependentPathways) {
        if (readId(pathway, 'counsellor_id') === counsellorId) {
            caseload.push({ ...pathway, person: 'dependent' });
        }
    }

    return caseload;
}

async function finalisePathway(args: {
    dataSource: DataSource;
    pathwayEntity: string;
    pathwayIdField: string;
    pathwayId: number;
    opportunityEntity: string;
}): Promise<Row[]> {
    const pathways = await loadRows(args.dataSource, args.pathwayEntity);
    const pathway = rowById(pathways, args.pathwayIdField, args.pathwayId);

    if (!pathway) {
        throw new Error(
            `finalise pathway found no ${args.pathwayIdField}=${args.pathwayId}`,
        );
    }

    await updateRow(args.dataSource, args.pathwayEntity, args.pathwayId, {
        status: 'final',
    });
    const finalPathway = { ...pathway, status: 'final' };
    const existing = await loadRows(args.dataSource, args.opportunityEntity);

    for (const opportunity of existing) {
        if (readId(opportunity, args.pathwayIdField) === args.pathwayId) {
            return [opportunity];
        }
    }

    const built = build_opportunity_from_pathway({
        records: [finalPathway],
        parent_id_field: args.pathwayIdField,
    });
    const opportunity = await createRow(
        args.dataSource,
        args.opportunityEntity,
        built[0] ?? {},
    );

    return [opportunity];
}

export const finaliseWorkerPathwayDefinition: FunctionDefinition = {
    function_name: 'finalise_worker_pathway',
    function_description:
        'Mark one worker pathway final and create its opportunity.',
    function_attributes: [
        { attribute_name: 'dataSource', attribute_data_type: 'object', order: 1 },
        {
            attribute_name: 'worker_pathway_id',
            attribute_data_type: 'number',
            order: 2,
        },
    ],
    function_returns: RECORDS_RETURN,
    is_async: true,
};

export async function finalise_worker_pathway(args: {
    dataSource: DataSource;
    worker_pathway_id: unknown;
}): Promise<Row[]> {
    return finalisePathway({
        dataSource: args.dataSource,
        pathwayEntity: 'worker_pathway',
        pathwayIdField: 'worker_pathway_id',
        pathwayId: readId(
            { worker_pathway_id: args.worker_pathway_id },
            'worker_pathway_id',
        ),
        opportunityEntity: 'worker_opportunity',
    });
}

export const finaliseDependentPathwayDefinition: FunctionDefinition = {
    function_name: 'finalise_dependent_pathway',
    function_description:
        'Mark one dependent pathway final and chosen, then create its opportunity.',
    function_attributes: [
        { attribute_name: 'dataSource', attribute_data_type: 'object', order: 1 },
        {
            attribute_name: 'dependent_pathway_id',
            attribute_data_type: 'number',
            order: 2,
        },
    ],
    function_returns: RECORDS_RETURN,
    is_async: true,
};

export async function finalise_dependent_pathway(args: {
    dataSource: DataSource;
    dependent_pathway_id: unknown;
}): Promise<Row[]> {
    const pathwayId = readId(
        { dependent_pathway_id: args.dependent_pathway_id },
        'dependent_pathway_id',
    );
    const pathways = await loadRows(args.dataSource, 'dependent_pathway');
    const pathway = rowById(pathways, 'dependent_pathway_id', pathwayId);

    if (pathway) {
        await updateRow(args.dataSource, 'dependent_pathway', pathwayId, {
            chosen: true,
        });
    }

    return finalisePathway({
        dataSource: args.dataSource,
        pathwayEntity: 'dependent_pathway',
        pathwayIdField: 'dependent_pathway_id',
        pathwayId,
        opportunityEntity: 'dependent_opportunity',
    });
}
