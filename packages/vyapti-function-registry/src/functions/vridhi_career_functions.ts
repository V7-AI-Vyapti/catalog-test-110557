import type { FunctionDefinition } from '../types.js';

type Row = Record<string, unknown>;

const RECORDS_RETURN = [
    {
        attribute_name: 'records',
        attribute_data_type: 'object[]',
        order: 1,
    },
];

const GOAL_LEVELS = {
    career_growth: 'moderate',
    better_job: 'zero',
    career_change: 'significant',
} as const;

const GAP_PATHWAYS = {
    moderate: {
        pathway_kind: 'upskilling',
        title: 'Upskilling',
        summary: 'Short courses close a moderate gap against the next role.',
    },
    zero: {
        pathway_kind: 'direct_employment',
        title: 'Direct employment',
        summary: 'Current skills meet the role. Pathway is direct employment.',
    },
    significant: {
        pathway_kind: 'transition',
        title: 'Career transition',
        summary:
            'Current trade does not meet the new role. Pathway is a transition.',
    },
} as const;

const PATHWAY_STEPS: Record<
    string,
    Array<{ title: string; detail: string }>
> = {
    upskilling: [
        {
            title: 'Short targeted course',
            detail: 'Close the listed missing skills',
        },
        {
            title: 'Practice on the current trade',
            detail: 'Apply the course on the job',
        },
        {
            title: 'Counsellor review',
            detail: 'Move status from initial toward final',
        },
    ],
    direct_employment: [
        {
            title: 'Match the current trade',
            detail: 'Opening fits the skill passport',
        },
        { title: 'Direct employment', detail: 'Apply without a bridge course' },
        {
            title: 'SDMS handoff',
            detail: 'Redirect through the opportunity url',
        },
    ],
    transition: [
        {
            title: 'New-trade foundation',
            detail: 'Start the skills the current trade lacks',
        },
        {
            title: 'Bridge course',
            detail: 'Move from the old trade into the target role',
        },
        {
            title: 'Transition placement',
            detail: 'Counsellor validates the new pathway',
        },
    ],
    higher_education: [
        {
            title: 'Stream and institute guidance',
            detail: 'Degree or diploma options',
        },
        {
            title: 'Entrance and scholarship support',
            detail: 'Application checklist',
        },
        { title: 'Education roadmap', detail: 'Counsellor-validated plan' },
    ],
    employment: [
        {
            title: 'Career cluster shortlisting',
            detail: 'Vocational and professional roles',
        },
        {
            title: 'Skill bridge courses',
            detail: 'Portfolio and interview prep',
        },
        { title: 'Job match', detail: 'Employer or apprenticeship opening' },
    ],
    self_employment: [
        {
            title: 'Enterprise orientation',
            detail: 'Ideation and market basics',
        },
        { title: 'Micro-business incubation', detail: 'Mentored sprint' },
        { title: 'Seed listing', detail: 'SDMS self-employment scheme' },
    ],
};

const DEPENDENT_PATHWAYS = [
    {
        pathway_kind: 'higher_education',
        title: 'Higher education',
        summary: 'Analytical depth suggests a degree or diploma path.',
    },
    {
        pathway_kind: 'employment',
        title: 'Employment',
        summary: 'Applied problem-solving aligns with a job pathway.',
    },
    {
        pathway_kind: 'self_employment',
        title: 'Self-employment',
        summary: 'Initiative aligns with an enterprise pathway.',
    },
] as const;

const DEFAULT_ROLE_REQUIREMENTS = {
    career_growth: {
        level: GOAL_LEVELS.career_growth,
        target_role: 'Senior skilled trade',
        missing_skills: ['supervision', 'blueprint reading'],
    },
    better_job: {
        level: GOAL_LEVELS.better_job,
        target_role: 'Employment in the current trade',
        missing_skills: [],
    },
    career_change: {
        level: GOAL_LEVELS.career_change,
        target_role: 'A new trade',
        missing_skills: ['new-trade foundation', 'bridge training'],
    },
};

type RoleRequirement = {
    level: string;
    target_role: string;
    missing_skills: string[];
};

function definition(args: {
    name: string;
    description: string;
    attributes: FunctionDefinition['function_attributes'];
}): FunctionDefinition {
    return {
        function_name: args.name,
        function_description: args.description,
        function_attributes: args.attributes,
        function_returns: RECORDS_RETURN,
        is_async: false,
    };
}

function isRow(value: unknown): value is Row {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asRows(value: unknown): Row[] {
    if (!Array.isArray(value)) {
        return [];
    }

    const rows: Row[] = [];

    for (const item of value) {
        if (isRow(item)) {
            rows.push(item);
        }
    }

    return rows;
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

function parseObject(value: unknown): Row {
    if (isRow(value)) {
        return value;
    }

    if (typeof value !== 'string' || value.trim().length === 0) {
        return {};
    }

    const parsed: unknown = JSON.parse(value);

    if (!isRow(parsed)) {
        throw new Error('Expected a JSON object');
    }

    return parsed;
}

function rowsByWorker(rows: Row[]): Map<number, Row[]> {
    const grouped = new Map<number, Row[]>();

    for (const row of rows) {
        const workerId = readId(row, 'worker_id');
        const existing = grouped.get(workerId);

        if (existing) {
            existing.push(row);
        } else {
            grouped.set(workerId, [row]);
        }
    }

    return grouped;
}

function joinNames(rows: Row[], key: string): string {
    const names: string[] = [];

    for (const row of rows) {
        const name = readText(row, key);

        if (name.length > 0 && !names.includes(name)) {
            names.push(name);
        }
    }

    return names.join(', ');
}

function sumYears(rows: Row[]): number {
    let total = 0;

    for (const row of rows) {
        const years = Number(row.years);

        if (Number.isFinite(years)) {
            total += years;
        }
    }

    return total;
}

function readRoleRequirements(value: unknown): Record<string, RoleRequirement> {
    const parsed = parseObject(value);
    const requirements: Record<string, RoleRequirement> = {};

    for (const [goal, fallback] of Object.entries(DEFAULT_ROLE_REQUIREMENTS)) {
        const configured = parsed[goal];
        const source = isRow(configured) ? configured : fallback;
        const missing = source.missing_skills;
        const missingSkills: string[] = [];

        if (Array.isArray(missing)) {
            for (const skill of missing) {
                if (typeof skill === 'string' && skill.trim().length > 0) {
                    missingSkills.push(skill.trim());
                }
            }
        } else {
            for (const skill of fallback.missing_skills) {
                missingSkills.push(skill);
            }
        }

        requirements[goal] = {
            level: readText(source, 'level') || fallback.level,
            target_role:
                readText(source, 'target_role') || fallback.target_role,
            missing_skills: missingSkills,
        };
    }

    return requirements;
}

function readPrompts(value: unknown): number[] {
    let parsed = value;

    if (typeof value === 'string' && value.includes('|')) {
        parsed = value.split('|');
    } else if (typeof value === 'string') {
        parsed = JSON.parse(value);
    }

    if (isRow(parsed) && 'prompts' in parsed) {
        parsed = parsed.prompts;
    }

    if (!Array.isArray(parsed) || parsed.length < 3) {
        throw new Error(
            'assessment.answers must be 2|2|2 or {"prompts":[q1,q2,q3]}',
        );
    }

    return [Number(parsed[0]), Number(parsed[1]), Number(parsed[2])];
}

const LEVEL_PATHWAY_USE = {
    moderate: 'upskilling',
    zero: 'direct_employment',
    significant: 'transition',
} as const;

function pickQualification(args: {
    rows: Row[];
    pathwayUse: string;
    skill?: string;
}): Row | undefined {
    for (const row of args.rows) {
        if (readText(row, 'pathway_use') !== args.pathwayUse) {
            continue;
        }

        if (args.skill && readText(row, 'related_skill') !== args.skill) {
            continue;
        }

        return row;
    }

    return undefined;
}

function pickCounsellorId(rows: Row[], sector: string): number {
    for (const row of rows) {
        if (
            readText(row, 'sector') === sector &&
            readText(row, 'cadre') === 'subject_expert'
        ) {
            return readId(row, 'counsellor_id');
        }
    }

    for (const row of rows) {
        if (readText(row, 'cadre') === 'general') {
            return readId(row, 'counsellor_id');
        }
    }

    return 0;
}

function parentKey(value: unknown): string {
    if (typeof value === 'string' && value.trim().length > 0) {
        return value.trim();
    }

    return 'worker_pathway_id';
}

function opportunityKind(pathwayKind: string): string {
    if (
        pathwayKind === 'direct_employment' ||
        pathwayKind === 'employment' ||
        pathwayKind === 'self_employment'
    ) {
        return 'job';
    }

    return 'training';
}

export const buildSkillPassportDefinition = definition({
    name: 'build_skill_passport',
    description:
        'Build one skill passport row per worker from worker, skill, experience, and qualification rows.',
    attributes: [
        {
            attribute_name: 'records',
            attribute_data_type: 'object[]',
            order: 1,
        },
        { attribute_name: 'skills', attribute_data_type: 'object[]', order: 2 },
        {
            attribute_name: 'experiences',
            attribute_data_type: 'object[]',
            order: 3,
        },
        {
            attribute_name: 'qualifications',
            attribute_data_type: 'object[]',
            order: 4,
        },
    ],
});

export function build_skill_passport(args: {
    records: Row[];
    skills: Row[];
    experiences: Row[];
    qualifications: Row[];
}): Row[] {
    const catalog = joinNames(asRows(args.skills), 'skill_name');
    const experienceByWorker = rowsByWorker(asRows(args.experiences));
    const qualificationByWorker = rowsByWorker(asRows(args.qualifications));
    const passports: Row[] = [];

    for (const worker of asRows(args.records)) {
        const workerId = readId(worker, 'worker_id');
        const trade = readText(worker, 'skill');
        const listed =
            catalog.length === 0 || catalog.split(', ').includes(trade)
                ? trade
                : `${trade} (unlisted)`;
        const experienceRows = experienceByWorker.get(workerId) ?? [];
        const qualificationRows = qualificationByWorker.get(workerId) ?? [];
        const qualificationSummary = joinNames(
            qualificationRows,
            'qualification_name',
        );

        passports.push({
            worker_id: workerId,
            trade,
            skill_summary: listed,
            experience_years: sumYears(experienceRows),
            qualification_summary:
                qualificationSummary.length > 0
                    ? qualificationSummary
                    : 'none recorded',
        });
    }

    return passports;
}

export const analyseSkillGapDefinition = definition({
    name: 'analyse_skill_gap',
    description:
        'Compare a career goal with the worker skill passport and role requirements. Levels are moderate, zero, or significant.',
    attributes: [
        { attribute_name: 'goals', attribute_data_type: 'object[]', order: 1 },
        {
            attribute_name: 'passports',
            attribute_data_type: 'object[]',
            order: 2,
        },
        {
            attribute_name: 'role_requirements',
            attribute_data_type: 'string',
            order: 3,
            default_quote_render: true,
        },
    ],
});

export function analyse_skill_gap(args: {
    goals: Row[];
    passports: Row[];
    role_requirements: unknown;
}): Row[] {
    const requirements = readRoleRequirements(args.role_requirements);
    const passports = new Map<number, Row>();

    for (const passport of asRows(args.passports)) {
        passports.set(readId(passport, 'worker_id'), passport);
    }

    const gaps: Row[] = [];

    for (const goal of asRows(args.goals)) {
        const workerId = readId(goal, 'worker_id');
        const goalName = readText(goal, 'goal');
        const requirement = requirements[goalName];
        const passport = passports.get(workerId);

        if (!requirement) {
            throw new Error(
                `analyse_skill_gap has no role requirement for goal=${goalName}`,
            );
        }

        if (!passport) {
            throw new Error(
                `analyse_skill_gap found no skill passport for worker_id=${workerId}`,
            );
        }

        const missing =
            requirement.missing_skills.length > 0
                ? requirement.missing_skills.join(', ')
                : 'none';

        gaps.push({
            worker_id: workerId,
            skill_passport_id: readId(passport, 'skill_passport_id'),
            career_goal_id: readId(goal, 'career_goal_id'),
            level: requirement.level,
            trade: readText(passport, 'trade'),
            summary: `${readText(passport, 'trade') || 'unspecified trade'} against ${requirement.target_role}. Missing: ${missing}.`,
        });
    }

    return gaps;
}

const SCORED_PATHWAY_USE = {
    higher_education: 'higher_education',
    employment: 'employment',
    self_employment: 'self_employment',
} as const;

function assessmentResultForWorker(
    rows: Row[],
    workerId: number,
): Row | undefined {
    for (const row of rows) {
        if (readId(row, 'worker_id') === workerId) {
            return row;
        }
    }

    return undefined;
}

export const buildPathwayFromGapDefinition = definition({
    name: 'build_pathway_from_gap',
    description:
        'Turn a skill gap into one pathway. assessment_results supply the psychometric signal that picks the NSQF pack. A gap with no result is skipped.',
    attributes: [
        {
            attribute_name: 'records',
            attribute_data_type: 'object[]',
            order: 1,
        },
        {
            attribute_name: 'qualifications',
            attribute_data_type: 'object[]',
            order: 2,
            required: false,
        },
        {
            attribute_name: 'counsellors',
            attribute_data_type: 'object[]',
            order: 3,
            required: false,
        },
        {
            attribute_name: 'assessment_results',
            attribute_data_type: 'object[]',
            order: 4,
            required: false,
        },
        {
            attribute_name: 'goals',
            attribute_data_type: 'object[]',
            order: 5,
            required: false,
        },
    ],
});

function goalForGap(goals: Row[], careerGoalId: number): Row | undefined {
    for (const goal of goals) {
        if (readId(goal, 'career_goal_id') === careerGoalId) {
            return goal;
        }
    }

    return undefined;
}

function packById(rows: Row[], qualificationId: number): Row | undefined {
    if (qualificationId < 1) {
        return undefined;
    }

    for (const row of rows) {
        if (readId(row, 'nsqf_qualification_id') === qualificationId) {
            return row;
        }
    }

    return undefined;
}

export function build_pathway_from_gap(args: {
    records: Row[];
    qualifications?: Row[];
    counsellors?: Row[];
    assessment_results?: Row[];
    goals?: Row[];
}): Row[] {
    const qualifications = asRows(args.qualifications);
    const counsellors = asRows(args.counsellors);
    const requireAssessment = args.assessment_results !== undefined;
    const assessmentResults = asRows(args.assessment_results);
    const goals = asRows(args.goals);
    const pathways: Row[] = [];

    for (const gap of asRows(args.records)) {
        const level = readText(gap, 'level');
        const planned = GAP_PATHWAYS[level as keyof typeof GAP_PATHWAYS];
        const pathwayUse =
            LEVEL_PATHWAY_USE[level as keyof typeof LEVEL_PATHWAY_USE];

        if (!planned || !pathwayUse) {
            throw new Error(`build_pathway_from_gap cannot map level=${level}`);
        }

        const workerId = readId(gap, 'worker_id');
        const assessmentResult = requireAssessment
            ? assessmentResultForWorker(assessmentResults, workerId)
            : undefined;

        if (requireAssessment && !assessmentResult) {
            continue;
        }

        const recommended = assessmentResult
            ? readText(assessmentResult, 'recommended_pathway')
            : '';
        const scoredUse =
            SCORED_PATHWAY_USE[recommended as keyof typeof SCORED_PATHWAY_USE];
        const trade = readText(gap, 'trade');
        const scoredPack = scoredUse
            ? pickQualification({
                  rows: qualifications,
                  pathwayUse: scoredUse,
                  skill: trade,
              })
            : undefined;
        const chosenGoal = goalForGap(goals, readId(gap, 'career_goal_id'));
        const chosenPack = packById(
            qualifications,
            chosenGoal ? readId(chosenGoal, 'nsqf_qualification_id') : 0,
        );
        const pack =
            chosenPack ??
            scoredPack ??
            pickQualification({
                rows: qualifications,
                pathwayUse,
                skill: trade,
            });
        const pathwayKind = chosenPack
            ? readText(chosenPack, 'pathway_use')
            : scoredPack
              ? recommended
              : planned.pathway_kind;
        const sector = pack ? readText(pack, 'sector') : '';
        const title = pack ? readText(pack, 'job_role') : planned.title;
        const signal = recommended.length > 0 ? recommended : 'none';
        const packSummary = pack
            ? ` NSQF ${readText(pack, 'qp_code')} ${title}.`
            : '';

        pathways.push({
            worker_id: workerId,
            skill_gap_id: readId(gap, 'skill_gap_id'),
            worker_assessment_result_id: assessmentResult
                ? readId(assessmentResult, 'worker_assessment_result_id')
                : 0,
            pathway_kind: pathwayKind,
            title,
            status: 'initial',
            summary: `${planned.summary} Psychometric signal: ${signal}.${packSummary}`,
            qp_code: pack ? readText(pack, 'qp_code') : '',
            nsqf_level: pack ? readId(pack, 'nsqf_level') : 0,
            sector,
            counsellor_id: pickCounsellorId(counsellors, sector),
        });
    }

    return pathways;
}

const DIRECT_EMPLOYMENT = 'direct_employment';

function latestAssessmentResult(
    rows: Row[],
    workerId: number,
): Row | undefined {
    let latest: Row | undefined;

    for (const row of rows) {
        if (readId(row, 'worker_id') !== workerId) {
            continue;
        }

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

function nsqfRoleRank(pathwayUse: string, recommended: string): number {
    if (pathwayUse === DIRECT_EMPLOYMENT) {
        return 0;
    }

    if (pathwayUse === recommended) {
        return 1;
    }

    return 2;
}

function compareNsqfRoles(recommended: string) {
    return function byRelevance(left: Row, right: Row): number {
        const rankDifference =
            nsqfRoleRank(readText(left, 'pathway_use'), recommended) -
            nsqfRoleRank(readText(right, 'pathway_use'), recommended);

        if (rankDifference !== 0) {
            return rankDifference;
        }

        return readText(left, 'job_role').localeCompare(
            readText(right, 'job_role'),
        );
    };
}

export const listWorkerNsqfRolesDefinition = definition({
    name: 'list_worker_nsqf_roles',
    description:
        'Return NSQF packs for one worker skill after a psychometric result. Direct employment packs are listed first.',
    attributes: [
        { attribute_name: 'worker_id', attribute_data_type: 'number', order: 1 },
        { attribute_name: 'workers', attribute_data_type: 'object[]', order: 2 },
        {
            attribute_name: 'assessment_results',
            attribute_data_type: 'object[]',
            order: 3,
        },
        {
            attribute_name: 'qualifications',
            attribute_data_type: 'object[]',
            order: 4,
        },
    ],
});

export function list_worker_nsqf_roles(args: {
    worker_id: unknown;
    workers?: Row[];
    assessment_results?: Row[];
    qualifications?: Row[];
}): Row[] {
    const workerId = readId({ worker_id: args.worker_id }, 'worker_id');
    let worker: Row | undefined;

    for (const row of asRows(args.workers)) {
        if (readId(row, 'worker_id') === workerId) {
            worker = row;
            break;
        }
    }

    if (!worker) {
        throw new Error(
            `list_worker_nsqf_roles found no worker_id=${workerId}`,
        );
    }

    const assessment = latestAssessmentResult(
        asRows(args.assessment_results),
        workerId,
    );

    if (!assessment) {
        throw new Error(
            `list_worker_nsqf_roles found no psychometric result for worker_id=${workerId}`,
        );
    }

    const skill = readText(worker, 'skill');
    const recommended = readText(assessment, 'recommended_pathway');
    const roles: Row[] = [];

    for (const pack of asRows(args.qualifications)) {
        if (readText(pack, 'related_skill') !== skill) {
            continue;
        }

        const pathwayUse = readText(pack, 'pathway_use');

        roles.push({
            worker_id: workerId,
            full_name: readText(worker, 'full_name'),
            skill,
            worker_assessment_result_id: readId(
                assessment,
                'worker_assessment_result_id',
            ),
            recommended_pathway: recommended,
            nsqf_qualification_id: readId(pack, 'nsqf_qualification_id'),
            sector: readText(pack, 'sector'),
            qp_code: readText(pack, 'qp_code'),
            job_role: readText(pack, 'job_role'),
            nsqf_level: readId(pack, 'nsqf_level'),
            related_skill: skill,
            pathway_use: pathwayUse,
            description: readText(pack, 'description'),
            matches_recommendation: pathwayUse === recommended,
        });
    }

    roles.sort(compareNsqfRoles(recommended));

    return roles;
}

export const buildPathwayStepsDefinition = definition({
    name: 'build_pathway_steps',
    description:
        'Expand each pathway into ordered steps. parent_id_field is the pathway primary key column to copy.',
    attributes: [
        {
            attribute_name: 'records',
            attribute_data_type: 'object[]',
            order: 1,
        },
        {
            attribute_name: 'parent_id_field',
            attribute_data_type: 'string',
            order: 2,
            required: false,
            default_value: 'worker_pathway_id',
            default_quote_render: true,
        },
    ],
});

export function build_pathway_steps(args: {
    records: Row[];
    parent_id_field?: string;
}): Row[] {
    const parentIdField = parentKey(args.parent_id_field);
    const steps: Row[] = [];

    for (const pathway of asRows(args.records)) {
        const kind = readText(pathway, 'pathway_kind');
        const planned = PATHWAY_STEPS[kind];

        if (!planned) {
            throw new Error(
                `build_pathway_steps has no steps for pathway_kind=${kind}`,
            );
        }

        for (let index = 0; index < planned.length; index += 1) {
            const step = planned[index];

            if (!step) {
                continue;
            }

            const qpCode = readText(pathway, 'qp_code');
            const detail =
                index === 0 && qpCode.length > 0
                    ? `${step.detail} Pack ${qpCode} at NSQF level ${readId(pathway, 'nsqf_level')}.`
                    : step.detail;

            steps.push({
                [parentIdField]: readId(pathway, parentIdField),
                step_order: index + 1,
                title: step.title,
                detail,
            });
        }
    }

    return steps;
}

export const scorePsychometricAssessmentDefinition = definition({
    name: 'score_psychometric_assessment',
    description:
        'Score psychometric answers into creative, analytical, and enterprise signals. owner_id_field is dependent_id or worker_id. assessment_id_field is the assessment primary key column.',
    attributes: [
        {
            attribute_name: 'records',
            attribute_data_type: 'object[]',
            order: 1,
        },
        {
            attribute_name: 'owner_id_field',
            attribute_data_type: 'string',
            order: 2,
            required: false,
            default_value: 'dependent_id',
            default_quote_render: true,
        },
        {
            attribute_name: 'assessment_id_field',
            attribute_data_type: 'string',
            order: 3,
            required: false,
            default_value: 'assessment_id',
            default_quote_render: true,
        },
    ],
});

function columnName(value: unknown, fallback: string): string {
    if (typeof value === 'string' && value.trim().length > 0) {
        return value.trim();
    }

    return fallback;
}

function resolveColumn(row: Row, requested: string, alternate: string): string {
    if (requested in row) {
        return requested;
    }

    if (alternate in row) {
        return alternate;
    }

    return requested;
}

export function score_psychometric_assessment(args: {
    records: Row[];
    owner_id_field?: string;
    assessment_id_field?: string;
}): Row[] {
    const requestedOwnerIdField = columnName(
        args.owner_id_field,
        'dependent_id',
    );
    const requestedAssessmentIdField = columnName(
        args.assessment_id_field,
        'assessment_id',
    );
    const results: Row[] = [];

    for (const assessment of asRows(args.records)) {
        const prompts = readPrompts(assessment.answers);
        const ownerIdField = resolveColumn(
            assessment,
            requestedOwnerIdField,
            'worker_id',
        );
        const assessmentIdField = resolveColumn(
            assessment,
            requestedAssessmentIdField,
            'worker_assessment_id',
        );
        let creative = 0;
        let analytical = 0;
        let enterprise = 0;

        if (prompts[0] === 1) creative += 1;
        if (prompts[0] === 2) analytical += 1;
        if (prompts[0] === 0) enterprise += 1;
        if (prompts[1] === 1) creative += 1;
        if (prompts[1] === 2) analytical += 1;
        if (prompts[1] === 0) enterprise += 1;
        if (prompts[2] === 0) enterprise += 2;

        let recommended = 'employment';

        if (prompts[2] === 2) {
            recommended = 'higher_education';
        } else if (prompts[2] === 0) {
            recommended = 'self_employment';
        }

        results.push({
            [assessmentIdField]: readId(assessment, assessmentIdField),
            [ownerIdField]: readId(assessment, ownerIdField),
            creative: Math.round((creative / 2) * 100),
            analytical: Math.round((analytical / 2) * 100),
            enterprise: Math.round((enterprise / 4) * 100),
            recommended_pathway: recommended,
        });
    }

    return results;
}

export const buildDependentPathwaysDefinition = definition({
    name: 'build_dependent_pathways',
    description:
        'Emit three pathway rows from one assessment result. The pack follows the parent trade, and the recommended kind is chosen.',
    attributes: [
        {
            attribute_name: 'records',
            attribute_data_type: 'object[]',
            order: 1,
        },
        {
            attribute_name: 'qualifications',
            attribute_data_type: 'object[]',
            order: 2,
            required: false,
        },
        {
            attribute_name: 'counsellors',
            attribute_data_type: 'object[]',
            order: 3,
            required: false,
        },
        {
            attribute_name: 'dependents',
            attribute_data_type: 'object[]',
            order: 4,
            required: false,
        },
        {
            attribute_name: 'workers',
            attribute_data_type: 'object[]',
            order: 5,
            required: false,
        },
    ],
});

function parentSkill(args: {
    result: Row;
    dependents: Row[];
    workers: Row[];
}): string {
    const dependentId = readId(args.result, 'dependent_id');
    let workerId = 0;

    for (const dependent of args.dependents) {
        if (readId(dependent, 'dependent_id') === dependentId) {
            workerId = readId(dependent, 'worker_id');
            break;
        }
    }

    for (const worker of args.workers) {
        if (readId(worker, 'worker_id') === workerId) {
            return readText(worker, 'skill');
        }
    }

    return '';
}

function packForDependent(args: {
    rows: Row[];
    pathwayUse: string;
    skill: string;
}): Row | undefined {
    if (args.skill) {
        const tradePack = pickQualification({
            rows: args.rows,
            pathwayUse: args.pathwayUse,
            skill: args.skill,
        });

        if (tradePack) {
            return tradePack;
        }
    }

    return pickQualification({
        rows: args.rows,
        pathwayUse: args.pathwayUse,
        skill: 'dependent',
    });
}

export function build_dependent_pathways(args: {
    records: Row[];
    qualifications?: Row[];
    counsellors?: Row[];
    dependents?: Row[];
    workers?: Row[];
}): Row[] {
    const qualifications = asRows(args.qualifications);
    const counsellors = asRows(args.counsellors);
    const dependents = asRows(args.dependents);
    const workers = asRows(args.workers);
    const pathways: Row[] = [];

    for (const result of asRows(args.records)) {
        const recommended = readText(result, 'recommended_pathway');
        const skill = parentSkill({ result, dependents, workers });

        for (const planned of DEPENDENT_PATHWAYS) {
            const pack = packForDependent({
                rows: qualifications,
                pathwayUse: planned.pathway_kind,
                skill,
            });
            const sector = pack ? readText(pack, 'sector') : '';
            const title = pack ? readText(pack, 'job_role') : planned.title;

            pathways.push({
                dependent_id: readId(result, 'dependent_id'),
                assessment_result_id: readId(result, 'assessment_result_id'),
                pathway_kind: planned.pathway_kind,
                title,
                status: 'initial',
                chosen: planned.pathway_kind === recommended,
                summary: `${planned.summary} Recommended signal: ${recommended}.`,
                qp_code: pack ? readText(pack, 'qp_code') : '',
                nsqf_level: pack ? readId(pack, 'nsqf_level') : 0,
                sector,
                counsellor_id: pickCounsellorId(counsellors, sector),
            });
        }
    }

    return pathways;
}

export const buildOpportunityFromPathwayDefinition = definition({
    name: 'build_opportunity_from_pathway',
    description:
        'Copy final pathways into opportunity rows. sdms_url is the SDMS redirect.',
    attributes: [
        {
            attribute_name: 'records',
            attribute_data_type: 'object[]',
            order: 1,
        },
        {
            attribute_name: 'parent_id_field',
            attribute_data_type: 'string',
            order: 2,
            required: false,
            default_value: 'worker_pathway_id',
            default_quote_render: true,
        },
    ],
});

export function build_opportunity_from_pathway(args: {
    records: Row[];
    parent_id_field?: string;
}): Row[] {
    const parentIdField = parentKey(args.parent_id_field);
    const opportunities: Row[] = [];

    for (const pathway of asRows(args.records)) {
        if (readText(pathway, 'status') !== 'final') {
            continue;
        }

        const pathwayKind = readText(pathway, 'pathway_kind');
        const pathwayId = readId(pathway, parentIdField);
        const kind = opportunityKind(pathwayKind);

        opportunities.push({
            [parentIdField]: pathwayId,
            title: readText(pathway, 'title'),
            kind,
            sdms_url: `https://sdms.gov.in/redirect?pathway=${pathwayKind}&pathway_id=${pathwayId}`,
            summary: readText(pathway, 'summary'),
            qp_code: readText(pathway, 'qp_code'),
            nsqf_level: readId(pathway, 'nsqf_level'),
        });
    }

    return opportunities;
}

const SQL_IDENTIFIER = /^[a-z][a-z0-9_]*$/;

type QueryableDataSource = {
    query: (sql: string) => Promise<unknown>;
};

function sqlIdentifier(value: string, label: string): string {
    const name = value.trim();

    if (!SQL_IDENTIFIER.test(name)) {
        throw new Error(
            `attach_foreign_key ${label} must be a simple name`,
        );
    }

    return name;
}

function coerceStoredId(value: unknown): number | string | null {
    if (value === null || value === undefined) {
        return null;
    }

    if (typeof value === 'number') {
        return value;
    }

    if (typeof value === 'string' && value.trim() !== '') {
        const numeric = Number(value);

        if (Number.isFinite(numeric)) {
            return numeric;
        }

        return value;
    }

    return null;
}

export const attachForeignKeyDefinition: FunctionDefinition = {
    function_name: 'attach_foreign_key',
    function_description:
        'Copy one stored foreign-key column onto records, matched by the row primary key.',
    function_attributes: [
        { attribute_name: 'records', attribute_data_type: 'object[]', order: 1 },
        {
            attribute_name: 'entity_name',
            attribute_data_type: 'string',
            order: 2,
            default_quote_render: true,
        },
        { attribute_name: 'dataSource', attribute_data_type: 'object', order: 3 },
        {
            attribute_name: 'key_field',
            attribute_data_type: 'string',
            order: 4,
            default_quote_render: true,
        },
        {
            attribute_name: 'foreign_key_field',
            attribute_data_type: 'string',
            order: 5,
            default_quote_render: true,
        },
    ],
    function_returns: RECORDS_RETURN,
    is_async: true,
};

export async function attach_foreign_key(args: {
    records: Row[];
    entity_name: string;
    dataSource: QueryableDataSource;
    key_field: string;
    foreign_key_field: string;
}): Promise<Row[]> {
    const records = asRows(args.records);

    if (records.length === 0) {
        return records;
    }

    const entityName = sqlIdentifier(args.entity_name, 'entity_name');
    const keyField = sqlIdentifier(args.key_field, 'key_field');
    const foreignKeyField = sqlIdentifier(
        args.foreign_key_field,
        'foreign_key_field',
    );
    const stored = await args.dataSource.query(
        `SELECT "${keyField}", "${foreignKeyField}" FROM "${entityName}"`,
    );

    if (!Array.isArray(stored)) {
        throw new Error(
            `attach_foreign_key could not read ${entityName}.${foreignKeyField}`,
        );
    }

    const foreignKeyByRecordId = new Map<string, number | string | null>();

    for (const item of stored) {
        if (!isRow(item)) {
            continue;
        }

        foreignKeyByRecordId.set(
            String(item[keyField]),
            coerceStoredId(item[foreignKeyField]),
        );
    }

    const withForeignKey: Row[] = [];

    for (const record of records) {
        const foreignKey = foreignKeyByRecordId.get(String(record[keyField]));

        if (foreignKey === undefined) {
            withForeignKey.push(record);
            continue;
        }

        withForeignKey.push({
            ...record,
            [foreignKeyField]: foreignKey,
        });
    }

    return withForeignKey;
}
