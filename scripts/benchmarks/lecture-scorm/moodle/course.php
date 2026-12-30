<?php
// A course, two students and the SCORM activity in a local Moodle. Development only.
// php course.php <moodle folder> <name of the activity> <package.zip> [popup: 0 or 1]
define('CLI_SCRIPT', true);
require($argv[1] . '/config.php');
require_once($CFG->dirroot . '/course/lib.php');
require_once($CFG->dirroot . '/course/modlib.php');
require_once($CFG->dirroot . '/user/lib.php');
\core\session\manager::set_user(get_admin());
set_config('passwordpolicy', 0);
$course = $DB->get_record('course', ['shortname' => 'rc']);
if (!$course) {
    $course = create_course((object)['fullname' => 'Circuitos', 'shortname' => 'rc', 'category' => 1, 'format' => 'topics', 'numsections' => 1]);
}
foreach ([['ana', 'Ana', 'Silva'], ['beto', 'Beto', 'Souza']] as [$login, $first, $last]) {
    if ($DB->record_exists('user', ['username' => $login])) {
        continue;
    }
    $id = user_create_user((object)['username' => $login, 'password' => 'aluno', 'firstname' => $first, 'lastname' => $last,
        'email' => "$login@example.com", 'confirmed' => 1, 'mnethostid' => $CFG->mnet_localhost_id, 'auth' => 'manual']);
    foreach (enrol_get_instances($course->id, true) as $instance) {
        if ($instance->enrol === 'manual') {
            enrol_get_plugin('manual')->enrol_user($instance, $id, 5);
        }
    }
}
$draft = file_get_unused_draft_itemid();
get_file_storage()->create_file_from_pathname(['contextid' => context_user::instance(get_admin()->id)->id, 'component' => 'user',
    'filearea' => 'draft', 'itemid' => $draft, 'filepath' => '/', 'filename' => 'aula.zip'], $argv[3]);
// The defaults of the installation, as in the form that a teacher sends without a change.
$info = (object)(array)get_config('scorm');
foreach (['modulename' => 'scorm', 'module' => $DB->get_field('modules', 'id', ['name' => 'scorm']), 'course' => $course->id, 'section' => 1, 'visible' => 1,
    'visibleoncoursepage' => 1, 'cmidnumber' => '', 'groupmode' => 0, 'groupingid' => 0, 'name' => $argv[2], 'intro' => '', 'introformat' => 1, 'scormtype' => 'local',
    'packagefile' => $draft, 'packageurl' => '', 'popup' => (int)($argv[4] ?? 0), 'width' => 100, 'height' => 500, 'timeopen' => 0, 'timeclose' => 0,
    'completion' => 0, 'coursemodule' => 0, 'instance' => 0, 'add' => 'scorm', 'update' => 0] as $name => $value) {
    $info->$name = $value;
}
echo json_encode(['cmid' => (int)add_moduleinfo($info, $course)->coursemodule]);
