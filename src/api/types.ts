export type StateType = "backlog" | "unstarted" | "started" | "done";
export type StoryType = "feature" | "bug" | "chore";

export type Me = {
	id: string;
	name: string;
	mention_name: string;
	workspace2: {
		name: string;
		url_slug: string;
		estimate_scale: number[];
		default_workflow_id: number;
	};
};

export type Member = {
	id: string;
	disabled: boolean;
	profile: { name: string; mention_name: string; deactivated: boolean };
};

export type WorkflowState = {
	id: number;
	name: string;
	type: StateType;
	position: number;
};

export type Workflow = {
	id: number;
	name: string;
	default_state_id: number;
	states: WorkflowState[];
};

export type Group = {
	id: string;
	name: string;
	mention_name: string;
	archived: boolean;
	member_ids: string[];
	default_workflow_id: number | null;
};

export type Iteration = {
	id: number;
	name: string;
	status: "unstarted" | "started" | "done";
	start_date: string;
	end_date: string;
	app_url: string;
	stats: {
		num_stories_done: number;
		num_stories_started: number;
		num_stories_unstarted: number;
		num_stories_backlog: number;
	};
};

export type Epic = {
	id: number;
	name: string;
	state: "to do" | "in progress" | "done";
	archived: boolean;
	deadline: string | null;
	app_url: string;
	stats: {
		num_stories_total: number;
		num_stories_done: number;
		num_stories_started: number;
	};
};

export type Label = {
	id: number;
	name: string;
};

export type StoryLink = {
	id: number;
	verb: "blocks" | "duplicates" | "relates to";
	subject_id: number;
	object_id: number;
};

export type PullRequest = {
	id: number;
	number: number;
	title: string;
	url: string;
	closed: boolean;
	merged: boolean;
	draft: boolean;
};

export type Branch = {
	id: number;
	name: string;
	url: string;
};

export type StorySlim = {
	id: number;
	name: string;
	story_type: StoryType;
	workflow_id: number;
	workflow_state_id: number;
	owner_ids: string[];
	estimate: number | null;
	epic_id: number | null;
	iteration_id: number | null;
	group_id: string | null;
	labels: Label[];
	deadline: string | null;
	blocked: boolean;
	blocker: boolean;
	archived: boolean;
	app_url: string;
	created_at: string;
	updated_at: string;
	completed_at: string | null;
	story_links: StoryLink[];
};

export type Task = {
	id: number;
	description: string;
	complete: boolean;
	position: number;
};

export type Comment = {
	id: number;
	text: string | null;
	author_id: string | null;
	created_at: string;
	deleted: boolean;
};

export type Story = StorySlim & {
	description: string;
	tasks: Task[];
	comments: Comment[];
	branches: Branch[];
	pull_requests: PullRequest[];
};

export type SearchPage<T> = {
	data: T[];
	next: string | null;
	total: number;
};

export type StoryPatch = {
	workflow_state_id?: number;
	owner_ids?: string[];
	estimate?: number | null;
	name?: string;
	description?: string;
	labels?: { name: string }[];
};

export type NewStory = {
	name: string;
	story_type: StoryType;
	workflow_state_id: number;
	owner_ids: string[];
	group_id?: string;
};
