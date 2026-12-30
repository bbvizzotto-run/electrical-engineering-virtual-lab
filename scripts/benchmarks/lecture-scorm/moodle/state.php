<?php
// What a local Moodle has about a SCORM activity, as JSON. Development only. php state.php <moodle folder> <course module>
define('CLI_SCRIPT', true);
require($argv[1] . '/config.php');
require_once($CFG->dirroot . '/mod/scorm/locallib.php');
require_once($CFG->libdir . '/gradelib.php');
$cm = get_coursemodule_from_id('scorm', (int)$argv[2], 0, false, MUST_EXIST);
$result = [];
foreach ($DB->get_records('user', ['auth' => 'manual', 'deleted' => 0]) as $user) {
    $attempts = [];
    $rows = $DB->get_recordset_sql('SELECT v.id, a.attempt, e.element, v.value FROM {scorm_attempt} a JOIN {scorm_scoes_value} v ON v.attemptid = a.id JOIN {scorm_element} e ON e.id = v.elementid
        WHERE a.scormid = ? AND a.userid = ? ORDER BY a.attempt, v.id', [$cm->instance, $user->id]);
    foreach ($rows as $row) {
        $attempts[$row->attempt][$row->element] = $row->value;
    }
    $grades = grade_get_grades($cm->course, 'mod', 'scorm', $cm->instance, $user->id);
    $grade = $grades->items[0]->grades[$user->id]->grade ?? null;
    $result[$user->username] = ['attempts' => $attempts, 'grade' => $grade === null ? null : round((float)$grade, 2)];
}
echo json_encode($result);
