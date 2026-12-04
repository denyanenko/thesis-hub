import { relations } from 'drizzle-orm/relations';
import {
  orgUnits,
  educationalPrograms,
  specialties,
  groups,
  students,
  users,
  supervisors,
  admins,
  refreshTokens,
  orgUnitAllowedChildren,
  userInvitations,
  thesisCampaigns,
  campaignGroups,
  campaignStudentOverrides,
  campaignSupervisors,
  theses,
  supervisionRequests,
  reviewCriteria,
  thesisReviewSubmissions,
  supervisorReviews,
  supervisorReviewScores,
  campaignSelectionSessions,
  chatRooms,
  chatParticipants,
  chatMessages,
  userNotificationPreferences,
  pushSubscriptions,
  systemNotifications,
  deadlines,
  deadlineSubmissions,
  deadlineReminderLogs,
} from './schema.js';

export const orgUnitsRelations = relations(orgUnits, ({ one, many }) => ({
  orgUnit: one(orgUnits, {
    fields: [orgUnits.parentId],
    references: [orgUnits.id],
    relationName: 'orgUnits_parentId_orgUnits_id',
  }),
  orgUnits: many(orgUnits, {
    relationName: 'orgUnits_parentId_orgUnits_id',
  }),
  replacedBy: one(orgUnits, {
    fields: [orgUnits.replacedById],
    references: [orgUnits.id],
    relationName: 'orgUnits_replacedById_orgUnits_id',
  }),
  replaces: many(orgUnits, {
    relationName: 'orgUnits_replacedById_orgUnits_id',
  }),
  educationalPrograms: many(educationalPrograms),
  supervisors: many(supervisors),
  admins: many(admins),
  orgUnitAllowedChildren: many(orgUnitAllowedChildren),
  thesisCampaigns: many(thesisCampaigns),
}));

export const educationalProgramsRelations = relations(
  educationalPrograms,
  ({ one, many }) => ({
    orgUnit: one(orgUnits, {
      fields: [educationalPrograms.orgUnitId],
      references: [orgUnits.id],
    }),
    specialty: one(specialties, {
      fields: [educationalPrograms.specialtyId],
      references: [specialties.id],
    }),
    replacedBy: one(educationalPrograms, {
      fields: [educationalPrograms.replacedById],
      references: [educationalPrograms.id],
      relationName: 'educationalPrograms_replacedById_educationalPrograms_id',
    }),
    replaces: many(educationalPrograms, {
      relationName: 'educationalPrograms_replacedById_educationalPrograms_id',
    }),
    groups: many(groups),
  }),
);

export const specialtiesRelations = relations(specialties, ({ one, many }) => ({
  replacedBy: one(specialties, {
    fields: [specialties.replacedById],
    references: [specialties.id],
    relationName: 'specialties_replacedById_specialties_id',
  }),
  replaces: many(specialties, {
    relationName: 'specialties_replacedById_specialties_id',
  }),
  educationalPrograms: many(educationalPrograms),
}));

export const groupsRelations = relations(groups, ({ one, many }) => ({
  educationalProgram: one(educationalPrograms, {
    fields: [groups.educationalProgramId],
    references: [educationalPrograms.id],
  }),
  students: many(students),
  campaignGroups: many(campaignGroups),
  theses: many(theses),
  deadlines: many(deadlines),
}));

export const studentsRelations = relations(students, ({ one, many }) => ({
  group: one(groups, {
    fields: [students.groupId],
    references: [groups.id],
  }),
  user: one(users, {
    fields: [students.userId],
    references: [users.id],
  }),
  campaignOverrides: many(campaignStudentOverrides),
  theses: many(theses),
  supervisionRequests: many(supervisionRequests),
  selectionSessions: many(campaignSelectionSessions),
  chatRooms: many(chatRooms),
}));

export const usersRelations = relations(users, ({ one, many }) => ({
  student: one(students),
  supervisor: one(supervisors),
  admin: one(admins),
  notificationPreferences: one(userNotificationPreferences),
  refreshTokens: many(refreshTokens),
  pushSubscriptions: many(pushSubscriptions),
  systemNotifications: many(systemNotifications),
  invitations: many(userInvitations, {
    relationName: 'userInvitations_userId_users_id',
  }),
  sentInvitations: many(userInvitations, {
    relationName: 'userInvitations_invitedByUserId_users_id',
  }),
  createdCampaigns: many(thesisCampaigns),
  chatParticipations: many(chatParticipants),
  chatMessages: many(chatMessages),
  personalDeadlines: many(deadlines, {
    relationName: 'deadlines_ownerUserId_users_id',
  }),
  createdDeadlines: many(deadlines, {
    relationName: 'deadlines_createdByUserId_users_id',
  }),
  deadlineSubmissions: many(deadlineSubmissions, {
    relationName: 'deadlineSubmissions_userId_users_id',
  }),
  reviewedDeadlineSubmissions: many(deadlineSubmissions, {
    relationName: 'deadlineSubmissions_reviewedByUserId_users_id',
  }),
  deadlineReminderLogs: many(deadlineReminderLogs),
}));

export const supervisorsRelations = relations(supervisors, ({ one, many }) => ({
  orgUnit: one(orgUnits, {
    fields: [supervisors.orgUnitId],
    references: [orgUnits.id],
  }),
  user: one(users, {
    fields: [supervisors.userId],
    references: [users.id],
  }),
  campaignSettings: many(campaignSupervisors),
  theses: many(theses),
  supervisionRequests: many(supervisionRequests),
  reviews: many(supervisorReviews),
  chatRooms: many(chatRooms),
  deadlines: many(deadlines),
}));

export const adminsRelations = relations(admins, ({ one }) => ({
  orgUnit: one(orgUnits, {
    fields: [admins.orgUnitId],
    references: [orgUnits.id],
  }),
  user: one(users, {
    fields: [admins.userId],
    references: [users.id],
  }),
}));

export const refreshTokensRelations = relations(
  refreshTokens,
  ({ one, many }) => ({
    refreshToken: one(refreshTokens, {
      fields: [refreshTokens.replacedById],
      references: [refreshTokens.id],
      relationName: 'refreshTokens_replacedById_refreshTokens_id',
    }),
    refreshTokens: many(refreshTokens, {
      relationName: 'refreshTokens_replacedById_refreshTokens_id',
    }),
    user: one(users, {
      fields: [refreshTokens.userId],
      references: [users.id],
    }),
  }),
);

export const orgUnitAllowedChildrenRelations = relations(
  orgUnitAllowedChildren,
  ({ one }) => ({
    orgUnit: one(orgUnits, {
      fields: [orgUnitAllowedChildren.orgUnitId],
      references: [orgUnits.id],
    }),
  }),
);

export const userInvitationsRelations = relations(
  userInvitations,
  ({ one }) => ({
    user: one(users, {
      fields: [userInvitations.userId],
      references: [users.id],
      relationName: 'userInvitations_userId_users_id',
    }),
    invitedBy: one(users, {
      fields: [userInvitations.invitedByUserId],
      references: [users.id],
      relationName: 'userInvitations_invitedByUserId_users_id',
    }),
  }),
);

export const thesisCampaignsRelations = relations(
  thesisCampaigns,
  ({ one, many }) => ({
    orgUnit: one(orgUnits, {
      fields: [thesisCampaigns.orgUnitId],
      references: [orgUnits.id],
    }),
    createdBy: one(users, {
      fields: [thesisCampaigns.createdByUserId],
      references: [users.id],
    }),
    campaignGroups: many(campaignGroups),
    studentOverrides: many(campaignStudentOverrides),
    supervisorSettings: many(campaignSupervisors),
    theses: many(theses),
    supervisionRequests: many(supervisionRequests),
    selectionSessions: many(campaignSelectionSessions),
    chatRooms: many(chatRooms),
    systemNotifications: many(systemNotifications),
    deadlines: many(deadlines),
    deadlineReminderLogs: many(deadlineReminderLogs),
  }),
);

export const campaignGroupsRelations = relations(
  campaignGroups,
  ({ one }) => ({
    campaign: one(thesisCampaigns, {
      fields: [campaignGroups.campaignId],
      references: [thesisCampaigns.id],
    }),
    group: one(groups, {
      fields: [campaignGroups.groupId],
      references: [groups.id],
    }),
  }),
);

export const campaignStudentOverridesRelations = relations(
  campaignStudentOverrides,
  ({ one }) => ({
    campaign: one(thesisCampaigns, {
      fields: [campaignStudentOverrides.campaignId],
      references: [thesisCampaigns.id],
    }),
    student: one(students, {
      fields: [campaignStudentOverrides.studentUserId],
      references: [students.userId],
    }),
  }),
);

export const campaignSupervisorsRelations = relations(
  campaignSupervisors,
  ({ one }) => ({
    campaign: one(thesisCampaigns, {
      fields: [campaignSupervisors.campaignId],
      references: [thesisCampaigns.id],
    }),
    supervisor: one(supervisors, {
      fields: [campaignSupervisors.supervisorUserId],
      references: [supervisors.userId],
    }),
  }),
);

export const thesesRelations = relations(theses, ({ one, many }) => ({
  campaign: one(thesisCampaigns, {
    fields: [theses.campaignId],
    references: [thesisCampaigns.id],
  }),
  student: one(students, {
    fields: [theses.studentUserId],
    references: [students.userId],
  }),
  supervisor: one(supervisors, {
    fields: [theses.supervisorUserId],
    references: [supervisors.userId],
  }),
  group: one(groups, {
    fields: [theses.groupId],
    references: [groups.id],
  }),
  reviewSubmission: one(thesisReviewSubmissions, {
    fields: [theses.id],
    references: [thesisReviewSubmissions.thesisId],
  }),
  deadlines: many(deadlines),
  deadlineSubmissions: many(deadlineSubmissions),
}));

export const supervisionRequestsRelations = relations(
  supervisionRequests,
  ({ one }) => ({
    campaign: one(thesisCampaigns, {
      fields: [supervisionRequests.campaignId],
      references: [thesisCampaigns.id],
    }),
    student: one(students, {
      fields: [supervisionRequests.studentUserId],
      references: [students.userId],
    }),
    supervisor: one(supervisors, {
      fields: [supervisionRequests.supervisorUserId],
      references: [supervisors.userId],
    }),
  }),
);

export const reviewCriteriaRelations = relations(
  reviewCriteria,
  ({ many }) => ({
    reviewScores: many(supervisorReviewScores),
  }),
);

export const thesisReviewSubmissionsRelations = relations(
  thesisReviewSubmissions,
  ({ one }) => ({
    thesis: one(theses, {
      fields: [thesisReviewSubmissions.thesisId],
      references: [theses.id],
    }),
  }),
);

export const supervisorReviewsRelations = relations(
  supervisorReviews,
  ({ one, many }) => ({
    supervisor: one(supervisors, {
      fields: [supervisorReviews.supervisorUserId],
      references: [supervisors.userId],
    }),
    scores: many(supervisorReviewScores),
  }),
);

export const supervisorReviewScoresRelations = relations(
  supervisorReviewScores,
  ({ one }) => ({
    review: one(supervisorReviews, {
      fields: [supervisorReviewScores.reviewId],
      references: [supervisorReviews.id],
    }),
    criterion: one(reviewCriteria, {
      fields: [supervisorReviewScores.criterionId],
      references: [reviewCriteria.id],
    }),
  }),
);

export const campaignSelectionSessionsRelations = relations(
  campaignSelectionSessions,
  ({ one }) => ({
    campaign: one(thesisCampaigns, {
      fields: [campaignSelectionSessions.campaignId],
      references: [thesisCampaigns.id],
    }),
    student: one(students, {
      fields: [campaignSelectionSessions.studentUserId],
      references: [students.userId],
    }),
  }),
);

export const chatRoomsRelations = relations(chatRooms, ({ one, many }) => ({
  campaign: one(thesisCampaigns, {
    fields: [chatRooms.campaignId],
    references: [thesisCampaigns.id],
  }),
  supervisor: one(supervisors, {
    fields: [chatRooms.supervisorUserId],
    references: [supervisors.userId],
  }),
  student: one(students, {
    fields: [chatRooms.studentUserId],
    references: [students.userId],
  }),
  createdBy: one(users, {
    fields: [chatRooms.createdByUserId],
    references: [users.id],
    relationName: 'chatRooms_createdByUserId_users_id',
  }),
  participants: many(chatParticipants),
  messages: many(chatMessages),
}));

export const chatParticipantsRelations = relations(
  chatParticipants,
  ({ one }) => ({
    room: one(chatRooms, {
      fields: [chatParticipants.roomId],
      references: [chatRooms.id],
    }),
    user: one(users, {
      fields: [chatParticipants.userId],
      references: [users.id],
    }),
  }),
);

export const chatMessagesRelations = relations(chatMessages, ({ one }) => ({
  room: one(chatRooms, {
    fields: [chatMessages.roomId],
    references: [chatRooms.id],
  }),
  sender: one(users, {
    fields: [chatMessages.senderUserId],
    references: [users.id],
  }),
}));

export const userNotificationPreferencesRelations = relations(
  userNotificationPreferences,
  ({ one }) => ({
    user: one(users, {
      fields: [userNotificationPreferences.userId],
      references: [users.id],
    }),
  }),
);

export const pushSubscriptionsRelations = relations(
  pushSubscriptions,
  ({ one }) => ({
    user: one(users, {
      fields: [pushSubscriptions.userId],
      references: [users.id],
    }),
  }),
);

export const systemNotificationsRelations = relations(
  systemNotifications,
  ({ one }) => ({
    user: one(users, {
      fields: [systemNotifications.userId],
      references: [users.id],
    }),
    campaign: one(thesisCampaigns, {
      fields: [systemNotifications.campaignId],
      references: [thesisCampaigns.id],
    }),
  }),
);

export const deadlinesRelations = relations(deadlines, ({ one, many }) => ({
  campaign: one(thesisCampaigns, {
    fields: [deadlines.campaignId],
    references: [thesisCampaigns.id],
  }),
  group: one(groups, {
    fields: [deadlines.groupId],
    references: [groups.id],
  }),
  supervisor: one(supervisors, {
    fields: [deadlines.supervisorUserId],
    references: [supervisors.userId],
  }),
  thesis: one(theses, {
    fields: [deadlines.thesisId],
    references: [theses.id],
  }),
  owner: one(users, {
    fields: [deadlines.ownerUserId],
    references: [users.id],
    relationName: 'deadlines_ownerUserId_users_id',
  }),
  createdBy: one(users, {
    fields: [deadlines.createdByUserId],
    references: [users.id],
    relationName: 'deadlines_createdByUserId_users_id',
  }),
  submissions: many(deadlineSubmissions),
  reminderLogs: many(deadlineReminderLogs),
}));

export const deadlineSubmissionsRelations = relations(
  deadlineSubmissions,
  ({ one }) => ({
    deadline: one(deadlines, {
      fields: [deadlineSubmissions.deadlineId],
      references: [deadlines.id],
    }),
    thesis: one(theses, {
      fields: [deadlineSubmissions.thesisId],
      references: [theses.id],
    }),
    user: one(users, {
      fields: [deadlineSubmissions.userId],
      references: [users.id],
      relationName: 'deadlineSubmissions_userId_users_id',
    }),
    reviewedBy: one(users, {
      fields: [deadlineSubmissions.reviewedByUserId],
      references: [users.id],
      relationName: 'deadlineSubmissions_reviewedByUserId_users_id',
    }),
  }),
);

export const deadlineReminderLogsRelations = relations(
  deadlineReminderLogs,
  ({ one }) => ({
    deadline: one(deadlines, {
      fields: [deadlineReminderLogs.deadlineId],
      references: [deadlines.id],
    }),
    campaign: one(thesisCampaigns, {
      fields: [deadlineReminderLogs.campaignId],
      references: [thesisCampaigns.id],
    }),
    user: one(users, {
      fields: [deadlineReminderLogs.userId],
      references: [users.id],
    }),
  }),
);
