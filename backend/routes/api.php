<?php

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;

/*
|--------------------------------------------------------------------------
| API Routes
|--------------------------------------------------------------------------
|
| Here is where you can register API routes for your application. These
| routes are loaded by the RouteServiceProvider within a group which
| is assigned the "api" middleware group. Enjoy building your API!
|
*/

Route::post('/login', [App\Http\Controllers\AuthController::class, 'login'])->middleware('throttle:login');

Route::middleware('auth:sanctum')->group(function () {
    Route::get('/user', [App\Http\Controllers\AuthController::class, 'me']);
    Route::post('/logout', [App\Http\Controllers\AuthController::class, 'logout']);
    Route::post('/push-subscriptions', [App\Http\Controllers\PushSubscriptionController::class, 'store']);
    Route::post('/presence/heartbeat', [App\Http\Controllers\UserPresenceController::class, 'heartbeat']);
    Route::get('/notifications', [App\Http\Controllers\UserNotificationController::class, 'index']);
    Route::patch('/notifications/read-all', [App\Http\Controllers\UserNotificationController::class, 'markAllRead']);
    Route::patch('/notifications/{notification}/read', [App\Http\Controllers\UserNotificationController::class, 'markRead']);

    Route::get('/supervisor/crew-tasks/export', App\Http\Controllers\SupervisorCrewTaskExportController::class)->middleware('throttle:10,1');
    Route::get('/supervisor/deadline-extension-requests', [App\Http\Controllers\TaskDeadlineExtensionRequestController::class, 'index']);
    Route::patch('/supervisor/deadline-extension-requests/{deadlineExtensionRequest}/review', [App\Http\Controllers\TaskDeadlineExtensionRequestController::class, 'review']);
    Route::get('/deadline-extension-requests/{deadlineExtensionRequest}/proof', [App\Http\Controllers\TaskDeadlineExtensionRequestController::class, 'proof']);

    // Dedicated manager assignment store; crew task IDs and relationship constraints stay independent.
    Route::get('/supervisor/manager-tasks', [App\Http\Controllers\ManagerTaskController::class, 'mine']);
    Route::get('/manager/supervisors/{supervisorId}/tasks', [App\Http\Controllers\ManagerTaskController::class, 'index']);
    Route::post('/manager/tasks', [App\Http\Controllers\ManagerTaskController::class, 'store']);
    Route::post('/manager/tasks/bulk', [App\Http\Controllers\ManagerTaskController::class, 'bulkStore']);
    Route::patch('/manager/task-batches/{id}', [App\Http\Controllers\ManagerTaskController::class, 'updateBatch']);
    Route::patch('/manager/tasks/{id}', [App\Http\Controllers\ManagerTaskController::class, 'update']);
    Route::delete('/manager/tasks/{id}', [App\Http\Controllers\ManagerTaskController::class, 'destroy']);
    Route::patch('/manager/tasks/{id}/status', [App\Http\Controllers\ManagerTaskController::class, 'updateStatus']);
    Route::post('/manager/tasks/{id}/reject', [App\Http\Controllers\ManagerTaskController::class, 'rejectEvidence']);
    Route::post('/manager/tasks/{id}/evidence', [App\Http\Controllers\ManagerTaskController::class, 'uploadEvidence']);
    Route::get('/manager/tasks/{taskId}/evidences/{evidenceId}/download', [App\Http\Controllers\ManagerTaskController::class, 'downloadEvidence']);

    // Manager Routes
    Route::get('/manager/supervisors', [App\Http\Controllers\ManagerController::class, 'getSupervisors']);
    Route::get('/manager/score-reports/options', [App\Http\Controllers\CmsScoreReportController::class, 'options']);
    Route::get('/manager/score-reports/{mode}', [App\Http\Controllers\CmsScoreReportController::class, 'index']);
    Route::get('/manager/score-reports/{mode}/details', [App\Http\Controllers\CmsScoreReportController::class, 'details']);
    Route::get('/manager/score-reports/{mode}/export', [App\Http\Controllers\CmsScoreReportController::class, 'export'])
        ->middleware('throttle:10,1');
    Route::get('/manager/supervisors/{id}/stats', [App\Http\Controllers\ManagerController::class, 'getSupervisorStats']);
    Route::get('/manager/supervisors/{id}/crews', [App\Http\Controllers\ManagerController::class, 'getSupervisorCrewTasks']);
    Route::get('/manager/evaluation-reopen-requests', [App\Http\Controllers\EvaluationReopenRequestController::class, 'index']);
    Route::patch('/manager/evaluation-reopen-requests/{evaluationReopenRequest}/review', [App\Http\Controllers\EvaluationReopenRequestController::class, 'review']);

    Route::get('/organization-chart', [App\Http\Controllers\OrganizationChartController::class, 'index']);
    Route::patch('/organization-chart/groups/{supervisor}/status', [App\Http\Controllers\OrganizationChartController::class, 'updateGroup']);
    Route::patch('/organization-chart/layout', [App\Http\Controllers\OrganizationChartController::class, 'updateLayout']);
    Route::post('/organization-chart/relations', [App\Http\Controllers\OrganizationChartController::class, 'storeRelation']);
    Route::patch('/organization-chart/relations/{reportingLine}', [App\Http\Controllers\OrganizationChartController::class, 'updateRelation']);
    Route::delete('/organization-chart/relations/{reportingLine}', [App\Http\Controllers\OrganizationChartController::class, 'destroyRelation']);
    Route::patch('/organization-chart/nodes/{username}/placement', [App\Http\Controllers\OrganizationChartController::class, 'placeNode']);
    Route::post('/organization-chart/nodes', [App\Http\Controllers\OrganizationChartController::class, 'storeNode']);
    Route::patch('/organization-chart/nodes/{username}', [App\Http\Controllers\OrganizationChartController::class, 'updateNode']);
    Route::delete('/organization-chart/nodes/{username}', [App\Http\Controllers\OrganizationChartController::class, 'destroyNode']);

    // Task Routes
    Route::get('/supervisor/{id}/tasks', [App\Http\Controllers\TaskController::class, 'index']);
    Route::get('/crews/{id}/tasks', [App\Http\Controllers\TaskController::class, 'index']);
    Route::post('/tasks', [App\Http\Controllers\TaskController::class, 'store']);
    Route::get('/task-catalog', [App\Http\Controllers\TaskController::class, 'taskCatalog']);
    Route::post('/tasks/bulk', [App\Http\Controllers\TaskController::class, 'bulkStore']);
    Route::patch('/task-batches/{id}', [App\Http\Controllers\TaskController::class, 'updateBatch']);
    Route::patch('/tasks/{id}', [App\Http\Controllers\TaskController::class, 'update']);
    Route::delete('/tasks/{id}', [App\Http\Controllers\TaskController::class, 'destroy']);
    Route::patch('/tasks/{id}/status', [App\Http\Controllers\TaskController::class, 'updateStatus']);
    Route::post('/tasks/{id}/reject', [App\Http\Controllers\TaskController::class, 'rejectEvidence']);
    Route::post('/tasks/{id}/evidence', [App\Http\Controllers\TaskController::class, 'uploadEvidence']);
    Route::post('/tasks/{task}/deadline-extension-requests', [App\Http\Controllers\TaskDeadlineExtensionRequestController::class, 'store']);

    // Evaluation Routes
    Route::post('/evaluations', [App\Http\Controllers\EvaluationController::class, 'store']);
    Route::get('/evaluations/check/{supervisorId}', [App\Http\Controllers\EvaluationController::class, 'checkPeriod']);
    Route::post('/evaluations/reopen-requests/{crew}', [App\Http\Controllers\EvaluationReopenRequestController::class, 'store']);

    // Crew Actions
    Route::post('/crew/activity', [App\Http\Controllers\ActivityController::class, 'logStationChange']);
    Route::get('/crew/activity-logs', [App\Http\Controllers\ActivityController::class, 'getLogs']);
    Route::post('/crew/read-guide', [App\Http\Controllers\TaskController::class, 'readGuide']);
    Route::get('/crew/check-guide', [App\Http\Controllers\TaskController::class, 'checkGuideStatus']);
    Route::get('/crew/stats', [App\Http\Controllers\CrewController::class, 'myStats']);
    Route::get('/work-stations', [App\Http\Controllers\ActivityController::class, 'getWorkStations']);
    Route::get('/evaluation-master/active', [App\Http\Controllers\AdminController::class, 'activeEvaluationMaster']);

    // CMS / Superadmin Routes
    Route::prefix('cms')->group(function () {
        Route::get('/server-time', [App\Http\Controllers\AdminController::class, 'serverTime']);
        Route::get('/overview', [App\Http\Controllers\AdminController::class, 'overview']);
        Route::get('/user-activity/online', [App\Http\Controllers\AdminController::class, 'getOnlineUsers']);
        Route::get('/user-activity/recent-logins', [App\Http\Controllers\AdminController::class, 'getRecentLogins']);
        Route::post('/users', [App\Http\Controllers\AdminController::class, 'storeUser']);
        Route::patch('/users/{username}', [App\Http\Controllers\AdminController::class, 'updateUser']);
        Route::get('/job-levels', [App\Http\Controllers\AdminController::class, 'getJobLevels']);
        Route::patch('/job-levels/{jobLevel}', [App\Http\Controllers\AdminController::class, 'updateJobLevel']);
        Route::get('/divisions', [App\Http\Controllers\AdminController::class, 'getDivisions']);
        Route::patch('/divisions/{division}', [App\Http\Controllers\AdminController::class, 'updateDivision']);
        Route::get('/locations', [App\Http\Controllers\AdminController::class, 'getLocations']);
        Route::post('/locations', [App\Http\Controllers\AdminController::class, 'storeLocation']);
        Route::patch('/locations/{initial}', [App\Http\Controllers\AdminController::class, 'updateLocation']);
        Route::delete('/locations/{initial}', [App\Http\Controllers\AdminController::class, 'destroyLocation']);
        Route::post('/user-locations/sync', [App\Http\Controllers\AdminController::class, 'syncUserLocationsFromUsers']);
        Route::post('/user-locations', [App\Http\Controllers\AdminController::class, 'storeUserLocation']);
        Route::patch('/user-locations/{userLocation}', [App\Http\Controllers\AdminController::class, 'updateUserLocation']);
        Route::post('/evaluation-masters', [App\Http\Controllers\AdminController::class, 'storeEvaluationMaster']);
        Route::patch('/evaluation-masters/{evaluationMaster}', [App\Http\Controllers\AdminController::class, 'updateEvaluationMaster']);
        Route::delete('/evaluation-masters/{evaluationMaster}', [App\Http\Controllers\AdminController::class, 'destroyEvaluationMaster']);
        Route::post('/scoring-rules', [App\Http\Controllers\AdminController::class, 'storeScoringRule']);
        Route::get('/score-reports/{mode}', [App\Http\Controllers\CmsScoreReportController::class, 'index']);
        Route::get('/score-reports/{mode}/details', [App\Http\Controllers\CmsScoreReportController::class, 'details']);
        Route::get('/score-reports/{mode}/export', [App\Http\Controllers\CmsScoreReportController::class, 'export'])
            ->middleware('throttle:10,1');
        Route::post('/roles', [App\Http\Controllers\AdminController::class, 'storeRole']);
        Route::patch('/roles/{role}', [App\Http\Controllers\AdminController::class, 'updateRole']);
        Route::delete('/roles/{role}', [App\Http\Controllers\AdminController::class, 'destroyRole']);
        Route::post('/app-roles', [App\Http\Controllers\AdminController::class, 'storeAppRole']);
        Route::patch('/app-roles/{appRole}', [App\Http\Controllers\AdminController::class, 'updateAppRole']);
        Route::delete('/app-roles/{appRole}', [App\Http\Controllers\AdminController::class, 'destroyAppRole']);
        Route::get('/regionals', [App\Http\Controllers\AdminController::class, 'getRegionals']);
        Route::post('/regionals', [App\Http\Controllers\AdminController::class, 'storeRegional']);
        Route::patch('/regionals/{regional}', [App\Http\Controllers\AdminController::class, 'updateRegional']);
        Route::delete('/regionals/{regional}', [App\Http\Controllers\AdminController::class, 'destroyRegional']);
        Route::get('/users', [App\Http\Controllers\AdminController::class, 'getUsers']);
        Route::get('/user-locations', [App\Http\Controllers\AdminController::class, 'getUserLocations']);
        Route::get('/leaders', [App\Http\Controllers\AdminController::class, 'getLeaders']);
        Route::get('/reporting-users', [App\Http\Controllers\AdminController::class, 'getReportingUsers']);
        Route::get('/reporting-lines', [App\Http\Controllers\AdminController::class, 'getReportingLines']);
        Route::get('/reporting-lines/import-template', [App\Http\Controllers\AdminController::class, 'downloadReportingLineImportTemplate'])
            ->middleware('throttle:30,1');
        Route::post('/reporting-lines/import-preview', [App\Http\Controllers\AdminController::class, 'previewReportingLineImport'])
            ->middleware('throttle:10,1');
        Route::post('/reporting-lines/import', [App\Http\Controllers\AdminController::class, 'importReportingLines'])
            ->middleware('throttle:5,1');

        Route::post('/reporting-lines', [App\Http\Controllers\AdminController::class, 'storeReportingLine']);
        Route::patch('/reporting-lines/{reportingLine}', [App\Http\Controllers\AdminController::class, 'updateReportingLine']);
        Route::delete('/reporting-lines/{reportingLine}', [App\Http\Controllers\AdminController::class, 'destroyReportingLine']);
        Route::post('/work-stations', [App\Http\Controllers\AdminController::class, 'storeWorkStation']);
        Route::patch('/work-stations/{workStation}', [App\Http\Controllers\AdminController::class, 'updateWorkStation']);
        Route::delete('/work-stations/{workStation}', [App\Http\Controllers\AdminController::class, 'destroyWorkStation']);
        Route::get('/task-catalog', [App\Http\Controllers\AdminController::class, 'getTaskCatalog']);
        Route::get('/task-usage/export', App\Http\Controllers\CmsTaskUsageExportController::class)
            ->middleware('throttle:10,1');
        Route::post('/work-stations/{workStation}/task-areas', [App\Http\Controllers\AdminController::class, 'storeTaskArea']);
        Route::patch('/task-areas/{taskArea}', [App\Http\Controllers\AdminController::class, 'updateTaskArea']);
        Route::delete('/task-areas/{taskArea}', [App\Http\Controllers\AdminController::class, 'destroyTaskArea']);
        Route::post('/task-areas/{taskArea}/task-definitions', [App\Http\Controllers\AdminController::class, 'storeTaskDefinition']);
        Route::patch('/task-definitions/{taskDefinition}', [App\Http\Controllers\AdminController::class, 'updateTaskDefinition']);
        Route::delete('/task-definitions/{taskDefinition}', [App\Http\Controllers\AdminController::class, 'destroyTaskDefinition']);
    });
});

// Supervisor Routes
Route::middleware(['auth:sanctum'])->prefix('supervisor')->group(function () {
    Route::get('/crews', [App\Http\Controllers\SupervisorController::class, 'index']);
    Route::get('/dashboard-summary', [App\Http\Controllers\SupervisorController::class, 'dashboardSummary']);
    Route::get('/stats', [App\Http\Controllers\SupervisorController::class, 'myStats']);
    Route::get('/team-scores/daily', [App\Http\Controllers\SupervisorController::class, 'teamDailyScores']);
    Route::get('/team-scores/daily/{crew}', [App\Http\Controllers\SupervisorController::class, 'teamDailyScoreDetail']);
    Route::get('/team-scores/monthly', [App\Http\Controllers\SupervisorController::class, 'teamMonthlyScores']);
    Route::get('/team-scores/monthly/{crew}', [App\Http\Controllers\SupervisorController::class, 'teamMonthlyScoreDetail']);
    Route::get('/cashier', [App\Http\Controllers\SupervisorCashierController::class, 'overview']);
    Route::patch('/cashier/crew/{crew}', [App\Http\Controllers\SupervisorCashierController::class, 'updateCashierId']);
    Route::get('/push-selling-campaigns', [App\Http\Controllers\SupervisorCashierController::class, 'campaigns']);
    Route::post('/push-selling-campaigns', [App\Http\Controllers\SupervisorCashierController::class, 'storeCampaign']);
    Route::get('/push-selling-campaigns/{campaign}', [App\Http\Controllers\SupervisorCashierController::class, 'showCampaign']);
    Route::patch('/push-selling-campaigns/{campaign}', [App\Http\Controllers\SupervisorCashierController::class, 'updateCampaign']);
    Route::get('/crew/{id}/eval-stats', [App\Http\Controllers\SupervisorController::class, 'getCrewEvalStats']);
    Route::get('/backup-options', [App\Http\Controllers\SupervisorBackupController::class, 'options']);
    Route::get('/backups', [App\Http\Controllers\SupervisorBackupController::class, 'index']);
    Route::post('/backups', [App\Http\Controllers\SupervisorBackupController::class, 'store']);
    Route::patch('/backups/{backupRequest}/respond', [App\Http\Controllers\SupervisorBackupController::class, 'respond']);
});

