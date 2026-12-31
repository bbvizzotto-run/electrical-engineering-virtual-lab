<?php
// Imports a Moodle XML in the question bank of a new course, as the page of Moodle does, and grades answers with its own code.
//   php import.php <moodle> <questions.xml> <cases.json> <en or pt_br>
// The cases are [{ id, response, expected, variant }], with `response` in the names of the fields of each type. `variant` is the place of a set of values. Prints a JSON. Only for a Moodle of tests.
define('CLI_SCRIPT', true);
[, $moodle, $file, $casesfile, $language] = $argv;
require($moodle . '/config.php');
require_once($CFG->libdir . '/questionlib.php');
require_once($CFG->dirroot . '/question/format.php');
require_once($CFG->dirroot . '/question/format/xml/format.php');
require_once($CFG->dirroot . '/question/engine/lib.php');
require_once($CFG->dirroot . '/course/lib.php');
\core\session\manager::set_user(get_admin());
$PAGE->set_url('/');
// Of the pack of a language, only what changes the reading of a number: 1.591,55 and not 1,591.55.
if ($language !== 'en') {
    make_writable_directory("$CFG->langotherroot/$language");
    file_put_contents("$CFG->langotherroot/$language/langconfig.php", "<?php\n\$string['thislanguage'] = 'Português'; \$string['decsep'] = ','; \$string['thousandssep'] = '.';\n");
    get_string_manager()->reset_caches();
    force_current_language($language);
}

$course = create_course((object) ['fullname' => 'XML ' . time(), 'shortname' => 'XML' . microtime(true), 'category' => 1]);
$context = context_course::instance($course->id);
$PAGE->set_context($context);
$category = question_make_default_categories([$context]);
$format = new qformat_xml();
$format->setCategory($category);
$format->setContexts([$context]);
$format->setCourse($course);
$format->setFilename($file);
$format->setRealfilename(basename($file));
$format->setMatchgrades('error');
$format->setCatfromfile(1);
$format->setContextfromfile(0);
$format->setStoponerror(1);
ob_start();
$done = $format->importpreprocess() && $format->importprocess() && $format->importpostprocess();
$messages = trim(html_entity_decode(strip_tags(preg_replace('~<hr ?/>.*?</p>~s', '', ob_get_clean()))));

$result = ['moodle' => $CFG->release, 'separator' => get_string('decsep', 'langconfig'), 'imported' => (bool) $done, 'messages' => $done ? '' : $messages, 'questions' => [], 'cases' => []];
$ids = [];
foreach ($format->questionids as $questionid) {
    $entry = get_question_bank_entry($questionid);
    $question = question_bank::load_question($questionid);
    $ids[$entry->idnumber] = $questionid;
    $files = $DB->get_records_select('files', "contextid = ? AND filename <> '.' AND (component = 'question' AND filearea IN ('questiontext', 'generalfeedback') AND itemid = ?
        OR component = 'qtype_match' AND filearea = 'subquestion' AND itemid IN (SELECT id FROM {qtype_match_subquestions} WHERE questionid = ?))", [$context->id, $questionid, $questionid], 'id');
    $result['questions'][] = ['id' => $entry->idnumber, 'type' => $question->qtype->name(), 'name' => $question->name, 'mark' => (float) $question->defaultmark, 'penalty' => (float) $question->penalty,
        'category' => $DB->get_field('question_categories', 'name', ['id' => $question->category]), 'text' => $question->questiontext, 'general' => $question->generalfeedback,
        'options' => $question instanceof qtype_multianswer_question ? array_values(array_map(fn($sub) => array_values(array_map(fn($answer) => [$answer->answer, $answer->feedback], $sub->answers)), $question->subquestions))
            : (isset($question->answers) ? array_values(array_map(fn($answer) => [$answer->answer, $answer->feedback], $question->answers)) : (isset($question->choices) ? array_values($question->choices) : [])),
        'files' => array_values(array_map(fn($item) => [$item->filearea, $item->filename, (int) $item->filesize], $files)), 'hints' => count($question->hints)];
}

/** The number that Moodle gave, in its own order, to the option in this place of the file. */
$option = function($question, int $place): string {
    $order = (new ReflectionProperty(qtype_multichoice_base::class, 'order'))->getValue($question);
    return (string) array_search(array_keys($question->answers)[$place], $order);
};
foreach (json_decode(file_get_contents($casesfile)) as $case) {
    if (!isset($ids[$case->id])) {
        $result['cases'][] = ['id' => $case->id, 'missing' => true];
        continue;
    }
    // A whole attempt, as in a quiz, with the grade at the end.
    $usage = question_engine::make_questions_usage_by_activity('core_question', $context);
    $usage->set_preferred_behaviour('deferredfeedback');
    $slot = $usage->add_question(question_bank::load_question($ids[$case->id]), 1);
    $variant = $case->variant ?? null;
    if ($variant === null) $usage->start_all_questions();
    else $usage->start_question($slot, $variant);
    $question = $usage->get_question($slot, false);
    $given = $case->response;
    $response = [];
    if ($question instanceof qtype_multichoice_multi_question) {
        foreach ($given->choices as $place) $response['choice' . $option($question, $place)] = '1';
    } else if ($question instanceof qtype_multichoice_single_question) {
        $response['answer'] = $option($question, $given->choice);
    } else if ($question instanceof qtype_match_question) {
        $stems = array_keys($question->stems);
        foreach ($question->get_stem_order() as $key => $stem) {
            $wanted = $given->pairs[array_search($stem, $stems)] ?? null;
            if ($wanted !== null) $response['sub' . $key] = (string) array_search(array_search($wanted, $question->choices), $question->get_choice_order());
        }
    } else if ($question instanceof qtype_multianswer_question) {
        foreach ($given->gaps as $number => $answer) {
            if ($answer === null) continue;
            $sub = $question->subquestions[$number + 1];
            $response['sub' . ($number + 1) . '_answer'] = $sub instanceof qtype_multichoice_base ? $option($sub, $answer) : $answer;
        }
    } else {
        $response = (array) $given;
    }
    $usage->process_action($slot, $response);
    $usage->finish_all_questions();
    $fraction = $usage->get_question_fraction($slot);
    // What the student reads, with the values in their places.
    $shown = $variant === null ? [] : ['variants' => (int) $question->get_num_variants(), 'text' => $question->questiontext, 'general' => $question->generalfeedback, 'hints' => array_values(array_map(fn($hint) => $hint->hint, $question->hints)),
        'answers' => array_values(array_map(fn($answer) => $answer->answer, $question->answers)), 'right' => $question->get_correct_response()];
    $result['cases'][] = $shown + ['id' => $case->id, 'fraction' => $fraction === null ? null : (float) $fraction, 'state' => get_class($usage->get_question_state($slot))];
}
echo json_encode($result, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES), "\n";
