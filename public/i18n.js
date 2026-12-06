import {assignmentRoleChoices} from './assignment-roles.js';
export const languages = [
  ['en','English'],['zh-CN','简体中文'],['zh-TW','繁體中文'],['de','Deutsch'],
  ['fr','Français'],['es','Español'],['ms','Bahasa Melayu'],['ja','日本語'],
  ['ko','한국어'],['pt','Português'],['ar','العربية'],['hi','हिन्दी'],
];

const dictionaries = {
  'zh-CN': {
    'Issue tracker':'问题跟踪器','Workspace':'工作区','Administration':'管理','Overview':'概览','All issues':'所有问题','My reports':'我的报告','User management':'用户管理','API access':'API 访问','Site management':'站点管理','Account security':'账户安全','Settings':'设置','Open another workspace':'打开其他工作区','Testing workspace':'测试工作区','Sample workspace':'示例工作区','Project sign-in':'项目登录','Guest user':'访客用户','Workspace preview':'工作区预览','Sign out':'退出登录','Sign in':'登录','Toggle menu':'切换菜单','Report issue':'报告问题','Workspace overview':'工作区概览','Monitor issues and testing progress across your workspace.':'监控工作区中的问题和测试进度。','Total issues':'问题总数','Open issues':'待处理问题','In progress':'处理中','All reported issues':'所有已报告问题','Awaiting work':'等待处理','Currently being worked on':'正在处理','Fixed and closed':'已修复并关闭','Issue activity':'问题活动','Reported and resolved issues over time':'问题报告与解决趋势','Status breakdown':'状态分布','Issues by current status':'按当前状态统计','Recent issues':'最近问题','View all':'查看全部','Issue':'问题','Status':'状态','Priority':'优先级','Reporter':'报告人','Assignee':'负责人','Open':'待处理','Fixed':'已修复','Closed':'已关闭','High':'高','Medium':'中','Low':'低','Unassigned':'未分配','No issues found':'未找到问题','Adjust the search or filters.':'请调整搜索或筛选条件。','Reported issues will appear here.':'已报告的问题将显示在此处。','Review and track issues across the testing workspace.':'查看并跟踪测试工作区中的问题。','Issues you have reported to the workspace.':'您向工作区报告的问题。','Search issues':'搜索问题','Search issues…':'搜索问题…','All statuses':'所有状态','All priorities':'所有优先级','All assignments':'所有分配','Assigned to me':'分配给我','Newest first':'最新优先','Recently updated':'最近更新','Highest priority':'最高优先级','Display language':'显示语言','Browser default':'浏览器默认','Use browser language':'使用浏览器语言','Language preference':'语言偏好','Choose the language used for this issue tracker.':'选择此问题跟踪器使用的语言。','Save settings':'保存设置','Cancel':'取消','Settings saved':'设置已保存','Close':'关闭','Retry':'重试','Name':'姓名','Email':'电子邮箱','Password':'密码','Name or email':'姓名或邮箱','Reporter sign in':'报告人登录','Administrator sign in':'管理员登录','Request reporter access':'申请报告人访问权限','Request access':'申请访问','Already have an account? Sign in':'已有账户？登录','Module':'模块','Description':'描述','Assigned to':'分配给','Not assigned':'未分配','Issue title':'问题标题','General':'通用','Other…':'其他…','Optional':'可选','Due by date':'截止日期','Due by time':'截止时间','Save status':'保存状态','Update status':'更新状态','Attachments':'附件','Activity history':'活动历史','Add comment':'添加评论','Share issue':'分享问题','Edit issue':'编辑问题','Delete issue':'删除问题','Back':'返回','Post comment':'发布评论','Save triage':'保存分诊','Show more issues':'显示更多问题','Reported':'已报告','Resolved':'已解决'
  },
  'zh-TW': {
    'Issue tracker':'問題追蹤器','Workspace':'工作區','Administration':'管理','Overview':'總覽','All issues':'所有問題','My reports':'我的回報','User management':'使用者管理','API access':'API 存取','Site management':'網站管理','Account security':'帳戶安全','Settings':'設定','Open another workspace':'開啟其他工作區','Testing workspace':'測試工作區','Sample workspace':'範例工作區','Project sign-in':'專案登入','Guest user':'訪客','Workspace preview':'工作區預覽','Sign out':'登出','Sign in':'登入','Toggle menu':'切換選單','Report issue':'回報問題','Workspace overview':'工作區總覽','Monitor issues and testing progress across your workspace.':'監控工作區中的問題與測試進度。','Total issues':'問題總數','Open issues':'待處理問題','In progress':'處理中','All reported issues':'所有已回報問題','Awaiting work':'等待處理','Currently being worked on':'目前處理中','Fixed and closed':'已修正並關閉','Issue activity':'問題活動','Reported and resolved issues over time':'問題回報與解決趨勢','Status breakdown':'狀態分布','Issues by current status':'依目前狀態統計','Recent issues':'最近問題','View all':'查看全部','Issue':'問題','Status':'狀態','Priority':'優先順序','Reporter':'回報者','Assignee':'負責人','Open':'待處理','Fixed':'已修正','Closed':'已關閉','High':'高','Medium':'中','Low':'低','Unassigned':'未指派','No issues found':'找不到問題','Adjust the search or filters.':'請調整搜尋或篩選條件。','Reported issues will appear here.':'已回報的問題會顯示在這裡。','Review and track issues across the testing workspace.':'檢視並追蹤測試工作區中的問題。','Issues you have reported to the workspace.':'您向工作區回報的問題。','Search issues':'搜尋問題','Search issues…':'搜尋問題…','All statuses':'所有狀態','All priorities':'所有優先順序','All assignments':'所有指派','Assigned to me':'指派給我','Newest first':'最新優先','Recently updated':'最近更新','Highest priority':'最高優先','Display language':'顯示語言','Browser default':'瀏覽器預設','Use browser language':'使用瀏覽器語言','Language preference':'語言偏好','Choose the language used for this issue tracker.':'選擇此問題追蹤器使用的語言。','Save settings':'儲存設定','Cancel':'取消','Settings saved':'設定已儲存','Close':'關閉','Retry':'重試','Name':'姓名','Email':'電子郵件','Password':'密碼','Name or email':'姓名或電子郵件','Reporter sign in':'回報者登入','Administrator sign in':'管理員登入','Request reporter access':'申請回報者權限','Request access':'申請存取','Already have an account? Sign in':'已有帳戶？登入','Module':'模組','Description':'說明','Assigned to':'指派給','Not assigned':'未指派','Issue title':'問題標題','General':'一般','Other…':'其他…','Optional':'選填','Due by date':'截止日期','Due by time':'截止時間','Save status':'儲存狀態','Update status':'更新狀態','Attachments':'附件','Activity history':'活動記錄','Add comment':'新增留言','Share issue':'分享問題','Edit issue':'編輯問題','Delete issue':'刪除問題','Back':'返回','Post comment':'發佈留言','Save triage':'儲存分流','Show more issues':'顯示更多問題','Reported':'已回報','Resolved':'已解決'
  },
  de: {
    'Issue tracker':'Issue-Tracker','Workspace':'Arbeitsbereich','Administration':'Verwaltung','Overview':'Übersicht','All issues':'Alle Issues','My reports':'Meine Meldungen','User management':'Benutzerverwaltung','API access':'API-Zugriff','Site management':'Website-Verwaltung','Account security':'Kontosicherheit','Settings':'Einstellungen','Open another workspace':'Anderen Arbeitsbereich öffnen','Testing workspace':'Test-Arbeitsbereich','Sample workspace':'Beispiel-Arbeitsbereich','Project sign-in':'Projektanmeldung','Guest user':'Gast','Workspace preview':'Arbeitsbereich-Vorschau','Sign out':'Abmelden','Sign in':'Anmelden','Toggle menu':'Menü umschalten','Report issue':'Issue melden','Workspace overview':'Arbeitsbereichsübersicht','Monitor issues and testing progress across your workspace.':'Issues und Testfortschritt im Arbeitsbereich überwachen.','Total issues':'Issues gesamt','Open issues':'Offene Issues','In progress':'In Bearbeitung','Resolved':'Gelöst','All reported issues':'Alle gemeldeten Issues','Awaiting work':'Wartet auf Bearbeitung','Currently being worked on':'Wird gerade bearbeitet','Fixed and closed':'Behoben und geschlossen','Issue activity':'Issue-Aktivität','Reported and resolved issues over time':'Gemeldete und gelöste Issues im Zeitverlauf','Status breakdown':'Statusübersicht','Issues by current status':'Issues nach aktuellem Status','Recent issues':'Neueste Issues','View all':'Alle anzeigen','Issue':'Issue','Status':'Status','Priority':'Priorität','Reporter':'Meldende Person','Assignee':'Zuständig','Reported':'Gemeldet','Open':'Offen','Fixed':'Behoben','Closed':'Geschlossen','High':'Hoch','Medium':'Mittel','Low':'Niedrig','Unassigned':'Nicht zugewiesen','No issues found':'Keine Issues gefunden','Adjust the search or filters.':'Suche oder Filter anpassen.','Reported issues will appear here.':'Gemeldete Issues erscheinen hier.','Review and track issues across the testing workspace.':'Issues im Test-Arbeitsbereich prüfen und verfolgen.','Issues you have reported to the workspace.':'Issues, die Sie gemeldet haben.','Search issues':'Issues suchen','Search issues…':'Issues suchen…','All statuses':'Alle Status','All priorities':'Alle Prioritäten','All assignments':'Alle Zuweisungen','Assigned to me':'Mir zugewiesen','Newest first':'Neueste zuerst','Recently updated':'Kürzlich aktualisiert','Highest priority':'Höchste Priorität','Display language':'Anzeigesprache','Browser default':'Browserstandard','Use browser language':'Browsersprache verwenden','Language preference':'Spracheinstellung','Choose the language used for this issue tracker.':'Wählen Sie die Sprache für diesen Issue-Tracker.','Save settings':'Einstellungen speichern','Cancel':'Abbrechen','Settings saved':'Einstellungen gespeichert','Close':'Schließen','Retry':'Erneut versuchen','Name':'Name','Email':'E-Mail','Password':'Passwort','Name or email':'Name oder E-Mail','Reporter sign in':'Reporter-Anmeldung','Administrator sign in':'Administrator-Anmeldung','Request reporter access':'Reporter-Zugriff anfordern','Request access':'Zugriff anfordern','Already have an account? Sign in':'Bereits registriert? Anmelden','Module':'Modul','Description':'Beschreibung','Assigned to':'Zugewiesen an','Not assigned':'Nicht zugewiesen','Issue title':'Issue-Titel','General':'Allgemein','Other…':'Andere…','Optional':'Optional','Due by date':'Fälligkeitsdatum','Due by time':'Fälligkeitszeit','Save status':'Status speichern','Update status':'Status aktualisieren','Attachments':'Anhänge','Activity history':'Aktivitätsverlauf','Add comment':'Kommentar hinzufügen','Share issue':'Issue teilen','Edit issue':'Problem bearbeiten','Delete issue':'Issue löschen','Back':'Zurück','Post comment':'Kommentar senden','Save triage':'Triage speichern','Show more issues':'Mehr Issues anzeigen'
  },
  fr: {
    'Issue tracker':'Suivi des problèmes','Workspace':'Espace de travail','Administration':'Administration','Overview':'Vue d’ensemble','All issues':'Tous les problèmes','My reports':'Mes signalements','User management':'Gestion des utilisateurs','API access':'Accès API','Site management':'Gestion du site','Account security':'Sécurité du compte','Settings':'Paramètres','Open another workspace':'Ouvrir un autre espace','Testing workspace':'Espace de test','Sample workspace':'Espace d’exemple','Project sign-in':'Connexion au projet','Guest user':'Invité','Workspace preview':'Aperçu de l’espace','Sign out':'Se déconnecter','Sign in':'Se connecter','Toggle menu':'Afficher le menu','Report issue':'Signaler un problème','Workspace overview':'Vue d’ensemble de l’espace','Monitor issues and testing progress across your workspace.':'Suivez les problèmes et la progression des tests.','Total issues':'Total des problèmes','Open issues':'Problèmes ouverts','In progress':'En cours','Resolved':'Résolus','All reported issues':'Tous les problèmes signalés','Awaiting work':'En attente','Currently being worked on':'En cours de traitement','Fixed and closed':'Corrigés et fermés','Issue activity':'Activité des problèmes','Reported and resolved issues over time':'Problèmes signalés et résolus au fil du temps','Status breakdown':'Répartition par état','Issues by current status':'Problèmes par état actuel','Recent issues':'Problèmes récents','View all':'Tout afficher','Issue':'Problème','Status':'État','Priority':'Priorité','Reporter':'Auteur','Assignee':'Responsable','Reported':'Signalé','Open':'Ouvert','Fixed':'Corrigé','Closed':'Fermé','High':'Haute','Medium':'Moyenne','Low':'Basse','Unassigned':'Non attribué','No issues found':'Aucun problème trouvé','Adjust the search or filters.':'Modifiez la recherche ou les filtres.','Reported issues will appear here.':'Les problèmes signalés apparaîtront ici.','Review and track issues across the testing workspace.':'Consultez et suivez les problèmes de l’espace de test.','Issues you have reported to the workspace.':'Problèmes que vous avez signalés.','Search issues':'Rechercher des problèmes','Search issues…':'Rechercher des problèmes…','All statuses':'Tous les états','All priorities':'Toutes les priorités','All assignments':'Toutes les attributions','Assigned to me':'Attribué à moi','Newest first':'Plus récents','Recently updated':'Récemment mis à jour','Highest priority':'Priorité la plus haute','Display language':'Langue d’affichage','Browser default':'Valeur du navigateur','Use browser language':'Utiliser la langue du navigateur','Language preference':'Préférence linguistique','Choose the language used for this issue tracker.':'Choisissez la langue de ce suivi des problèmes.','Save settings':'Enregistrer','Cancel':'Annuler','Settings saved':'Paramètres enregistrés','Close':'Fermer','Retry':'Réessayer','Name':'Nom','Email':'E-mail','Password':'Mot de passe','Name or email':'Nom ou e-mail','Reporter sign in':'Connexion du rapporteur','Administrator sign in':'Connexion administrateur','Request reporter access':'Demander un accès rapporteur','Request access':'Demander l’accès','Already have an account? Sign in':'Déjà inscrit ? Se connecter','Module':'Module','Description':'Description','Assigned to':'Attribué à','Not assigned':'Non attribué','Issue title':'Titre du problème','General':'Général','Other…':'Autre…','Optional':'Facultatif','Due by date':'Date d’échéance','Due by time':'Heure d’échéance','Save status':'Enregistrer l’état','Update status':'Mettre à jour l’état','Attachments':'Pièces jointes','Activity history':'Historique d’activité','Add comment':'Ajouter un commentaire','Share issue':'Partager le problème','Edit issue':'Modifier le problème','Delete issue':'Supprimer le problème','Back':'Retour','Post comment':'Publier','Save triage':'Enregistrer le triage','Show more issues':'Afficher plus de problèmes'
  },
  es: {
    'Issue tracker':'Seguimiento de incidencias','Workspace':'Espacio de trabajo','Administration':'Administración','Overview':'Resumen','All issues':'Todas las incidencias','My reports':'Mis informes','User management':'Gestión de usuarios','API access':'Acceso a la API','Site management':'Gestión del sitio','Account security':'Seguridad de la cuenta','Settings':'Configuración','Open another workspace':'Abrir otro espacio','Testing workspace':'Espacio de pruebas','Sample workspace':'Espacio de ejemplo','Project sign-in':'Acceso al proyecto','Guest user':'Invitado','Workspace preview':'Vista previa del espacio','Sign out':'Cerrar sesión','Sign in':'Iniciar sesión','Toggle menu':'Alternar menú','Report issue':'Informar incidencia','Workspace overview':'Resumen del espacio','Monitor issues and testing progress across your workspace.':'Supervisa las incidencias y el progreso de las pruebas.','Total issues':'Incidencias totales','Open issues':'Incidencias abiertas','In progress':'En curso','Resolved':'Resueltas','All reported issues':'Todas las incidencias informadas','Awaiting work':'Pendientes','Currently being worked on':'En proceso','Fixed and closed':'Corregidas y cerradas','Issue activity':'Actividad de incidencias','Reported and resolved issues over time':'Incidencias informadas y resueltas a lo largo del tiempo','Status breakdown':'Desglose por estado','Issues by current status':'Incidencias por estado actual','Recent issues':'Incidencias recientes','View all':'Ver todas','Issue':'Incidencia','Status':'Estado','Priority':'Prioridad','Reporter':'Informante','Assignee':'Responsable','Reported':'Informada','Open':'Abierta','Fixed':'Corregida','Closed':'Cerrada','High':'Alta','Medium':'Media','Low':'Baja','Unassigned':'Sin asignar','No issues found':'No se encontraron incidencias','Adjust the search or filters.':'Ajusta la búsqueda o los filtros.','Reported issues will appear here.':'Las incidencias informadas aparecerán aquí.','Review and track issues across the testing workspace.':'Revisa y sigue incidencias en el espacio de pruebas.','Issues you have reported to the workspace.':'Incidencias que has informado.','Search issues':'Buscar incidencias','Search issues…':'Buscar incidencias…','All statuses':'Todos los estados','All priorities':'Todas las prioridades','All assignments':'Todas las asignaciones','Assigned to me':'Asignadas a mí','Newest first':'Más recientes','Recently updated':'Actualizadas recientemente','Highest priority':'Mayor prioridad','Display language':'Idioma de visualización','Browser default':'Predeterminado del navegador','Use browser language':'Usar idioma del navegador','Language preference':'Preferencia de idioma','Choose the language used for this issue tracker.':'Elige el idioma de este seguimiento de incidencias.','Save settings':'Guardar configuración','Cancel':'Cancelar','Settings saved':'Configuración guardada','Close':'Cerrar','Retry':'Reintentar','Name':'Nombre','Email':'Correo electrónico','Password':'Contraseña','Name or email':'Nombre o correo','Reporter sign in':'Acceso de informante','Administrator sign in':'Acceso de administrador','Request reporter access':'Solicitar acceso de informante','Request access':'Solicitar acceso','Already have an account? Sign in':'¿Ya tienes cuenta? Inicia sesión','Module':'Módulo','Description':'Descripción','Assigned to':'Asignada a','Not assigned':'Sin asignar','Issue title':'Título de la incidencia','General':'General','Other…':'Otro…','Optional':'Opcional','Due by date':'Fecha límite','Due by time':'Hora límite','Save status':'Guardar estado','Update status':'Actualizar estado','Attachments':'Adjuntos','Activity history':'Historial de actividad','Add comment':'Añadir comentario','Share issue':'Compartir incidencia','Edit issue':'Editar incidencia','Delete issue':'Eliminar incidencia','Back':'Volver','Post comment':'Publicar comentario','Save triage':'Guardar triaje','Show more issues':'Mostrar más incidencias'
  },
  ms: {
    'Issue tracker':'Penjejak isu','Workspace':'Ruang kerja','Administration':'Pentadbiran','Overview':'Gambaran keseluruhan','All issues':'Semua isu','My reports':'Laporan saya','User management':'Pengurusan pengguna','API access':'Akses API','Site management':'Pengurusan laman','Account security':'Keselamatan akaun','Settings':'Tetapan','Open another workspace':'Buka ruang kerja lain','Testing workspace':'Ruang kerja ujian','Sample workspace':'Ruang kerja contoh','Project sign-in':'Log masuk projek','Guest user':'Pengguna tetamu','Workspace preview':'Pratonton ruang kerja','Sign out':'Log keluar','Sign in':'Log masuk','Toggle menu':'Togol menu','Report issue':'Laporkan isu','Workspace overview':'Gambaran ruang kerja','Monitor issues and testing progress across your workspace.':'Pantau isu dan kemajuan ujian dalam ruang kerja anda.','Total issues':'Jumlah isu','Open issues':'Isu terbuka','In progress':'Sedang dijalankan','Resolved':'Diselesaikan','All reported issues':'Semua isu dilaporkan','Awaiting work':'Menunggu tindakan','Currently being worked on':'Sedang diusahakan','Fixed and closed':'Dibaiki dan ditutup','Issue activity':'Aktiviti isu','Reported and resolved issues over time':'Isu dilaporkan dan diselesaikan mengikut masa','Status breakdown':'Pecahan status','Issues by current status':'Isu mengikut status semasa','Recent issues':'Isu terkini','View all':'Lihat semua','Issue':'Isu','Status':'Status','Priority':'Keutamaan','Reporter':'Pelapor','Assignee':'Penerima tugas','Reported':'Dilaporkan','Open':'Terbuka','Fixed':'Dibaiki','Closed':'Ditutup','High':'Tinggi','Medium':'Sederhana','Low':'Rendah','Unassigned':'Belum ditugaskan','No issues found':'Tiada isu ditemui','Adjust the search or filters.':'Laraskan carian atau penapis.','Reported issues will appear here.':'Isu yang dilaporkan akan muncul di sini.','Review and track issues across the testing workspace.':'Semak dan jejaki isu dalam ruang kerja ujian.','Issues you have reported to the workspace.':'Isu yang anda laporkan.','Search issues':'Cari isu','Search issues…':'Cari isu…','All statuses':'Semua status','All priorities':'Semua keutamaan','All assignments':'Semua tugasan','Assigned to me':'Ditugaskan kepada saya','Newest first':'Terbaharu dahulu','Recently updated':'Dikemas kini baru-baru ini','Highest priority':'Keutamaan tertinggi','Display language':'Bahasa paparan','Browser default':'Lalai pelayar','Use browser language':'Gunakan bahasa pelayar','Language preference':'Keutamaan bahasa','Choose the language used for this issue tracker.':'Pilih bahasa untuk penjejak isu ini.','Save settings':'Simpan tetapan','Cancel':'Batal','Settings saved':'Tetapan disimpan','Close':'Tutup','Retry':'Cuba lagi','Name':'Nama','Email':'E-mel','Password':'Kata laluan','Name or email':'Nama atau e-mel','Reporter sign in':'Log masuk pelapor','Administrator sign in':'Log masuk pentadbir','Request reporter access':'Minta akses pelapor','Request access':'Minta akses','Already have an account? Sign in':'Sudah ada akaun? Log masuk','Module':'Modul','Description':'Penerangan','Assigned to':'Ditugaskan kepada','Not assigned':'Belum ditugaskan','Issue title':'Tajuk isu','General':'Umum','Other…':'Lain-lain…','Optional':'Pilihan','Due by date':'Tarikh akhir','Due by time':'Masa akhir','Save status':'Simpan status','Update status':'Kemas kini status','Attachments':'Lampiran','Activity history':'Sejarah aktiviti','Add comment':'Tambah komen','Share issue':'Kongsi isu','Edit issue':'Edit masalah','Delete issue':'Padam isu','Back':'Kembali','Post comment':'Hantar komen','Save triage':'Simpan triage','Show more issues':'Tunjukkan lebih banyak isu'
  },
  ja: {
    'Issue tracker':'課題トラッカー','Workspace':'ワークスペース','Administration':'管理','Overview':'概要','All issues':'すべての課題','My reports':'自分の報告','User management':'ユーザー管理','API access':'API アクセス','Site management':'サイト管理','Account security':'アカウントのセキュリティ','Settings':'設定','Open another workspace':'別のワークスペースを開く','Testing workspace':'テスト用ワークスペース','Sample workspace':'サンプルワークスペース','Project sign-in':'プロジェクトにサインイン','Guest user':'ゲストユーザー','Workspace preview':'ワークスペースのプレビュー','Sign out':'サインアウト','Sign in':'サインイン','Toggle menu':'メニューを切り替え','Report issue':'課題を報告','Workspace overview':'ワークスペースの概要','Monitor issues and testing progress across your workspace.':'ワークスペースの課題とテスト進捗を確認できます。','Total issues':'課題の合計','Open issues':'未対応の課題','In progress':'対応中','Resolved':'解決済み','All reported issues':'報告されたすべての課題','Awaiting work':'対応待ち','Currently being worked on':'現在対応中','Fixed and closed':'修正してクローズ','Issue activity':'課題のアクティビティ','Reported and resolved issues over time':'課題の報告と解決の推移','Status breakdown':'ステータスの内訳','Issues by current status':'現在のステータス別の課題','Recent issues':'最近の課題','View all':'すべて表示','Issue':'課題','Status':'ステータス','Priority':'優先度','Reporter':'報告者','Assignee':'担当者','Reported':'報告日時','Open':'未対応','Fixed':'修正済み','Closed':'クローズ','High':'高','Medium':'中','Low':'低','Unassigned':'未割り当て','No issues found':'課題が見つかりません','Adjust the search or filters.':'検索条件またはフィルターを変更してください。','Reported issues will appear here.':'報告された課題がここに表示されます。','Review and track issues across the testing workspace.':'テスト用ワークスペースの課題を確認・追跡します。','Issues you have reported to the workspace.':'あなたが報告した課題です。','Search issues':'課題を検索','Search issues…':'課題を検索…','All statuses':'すべてのステータス','All priorities':'すべての優先度','All assignments':'すべての割り当て','Assigned to me':'自分に割り当て','Newest first':'新しい順','Recently updated':'最近の更新順','Highest priority':'優先度の高い順','Display language':'表示言語','Browser default':'ブラウザーの既定値','Use browser language':'ブラウザーの言語を使用','Language preference':'言語設定','Choose the language used for this issue tracker.':'この課題トラッカーで使用する言語を選択します。','Save settings':'設定を保存','Cancel':'キャンセル','Settings saved':'設定を保存しました','Close':'閉じる','Retry':'再試行','Name':'名前','Email':'メール','Password':'パスワード','Name or email':'名前またはメール','Reporter sign in':'報告者としてサインイン','Administrator sign in':'管理者としてサインイン','Request reporter access':'報告者アクセスを申請','Request access':'アクセスを申請','Already have an account? Sign in':'アカウントをお持ちですか？ サインイン','Module':'モジュール','Description':'説明','Assigned to':'担当者','Not assigned':'未割り当て','Issue title':'課題のタイトル','General':'一般','Other…':'その他…','Optional':'任意','Due by date':'期限日','Due by time':'期限時刻','Save status':'ステータスを保存','Update status':'ステータスを更新','Attachments':'添付ファイル','Activity history':'アクティビティ履歴','Add comment':'コメントを追加','Share issue':'課題を共有','Edit issue':'問題を編集','Delete issue':'課題を削除','Back':'戻る','Post comment':'コメントを投稿','Save triage':'トリアージを保存','Show more issues':'さらに表示'
  },
  ko: {
    'Issue tracker':'이슈 트래커','Workspace':'작업 공간','Administration':'관리','Overview':'개요','All issues':'모든 이슈','My reports':'내 보고서','User management':'사용자 관리','API access':'API 액세스','Site management':'사이트 관리','Account security':'계정 보안','Settings':'설정','Open another workspace':'다른 작업 공간 열기','Testing workspace':'테스트 작업 공간','Sample workspace':'샘플 작업 공간','Project sign-in':'프로젝트 로그인','Guest user':'게스트 사용자','Workspace preview':'작업 공간 미리 보기','Sign out':'로그아웃','Sign in':'로그인','Toggle menu':'메뉴 전환','Report issue':'이슈 보고','Workspace overview':'작업 공간 개요','Monitor issues and testing progress across your workspace.':'작업 공간의 이슈와 테스트 진행 상황을 모니터링하세요.','Total issues':'전체 이슈','Open issues':'열린 이슈','In progress':'진행 중','Resolved':'해결됨','All reported issues':'보고된 모든 이슈','Awaiting work':'작업 대기','Currently being worked on':'현재 작업 중','Fixed and closed':'수정 및 종료','Issue activity':'이슈 활동','Reported and resolved issues over time':'시간별 보고 및 해결된 이슈','Status breakdown':'상태 분석','Issues by current status':'현재 상태별 이슈','Recent issues':'최근 이슈','View all':'모두 보기','Issue':'이슈','Status':'상태','Priority':'우선순위','Reporter':'보고자','Assignee':'담당자','Reported':'보고일','Open':'열림','Fixed':'수정됨','Closed':'종료됨','High':'높음','Medium':'중간','Low':'낮음','Unassigned':'미할당','No issues found':'이슈를 찾을 수 없습니다','Adjust the search or filters.':'검색 또는 필터를 조정하세요.','Reported issues will appear here.':'보고된 이슈가 여기에 표시됩니다.','Review and track issues across the testing workspace.':'테스트 작업 공간의 이슈를 검토하고 추적하세요.','Issues you have reported to the workspace.':'작업 공간에 보고한 이슈입니다.','Search issues':'이슈 검색','Search issues…':'이슈 검색…','All statuses':'모든 상태','All priorities':'모든 우선순위','All assignments':'모든 할당','Assigned to me':'나에게 할당됨','Newest first':'최신순','Recently updated':'최근 업데이트순','Highest priority':'높은 우선순위순','Display language':'표시 언어','Browser default':'브라우저 기본값','Use browser language':'브라우저 언어 사용','Language preference':'언어 설정','Choose the language used for this issue tracker.':'이 이슈 트래커에서 사용할 언어를 선택하세요.','Save settings':'설정 저장','Cancel':'취소','Settings saved':'설정이 저장되었습니다','Close':'닫기','Retry':'다시 시도','Name':'이름','Email':'이메일','Password':'비밀번호','Name or email':'이름 또는 이메일','Reporter sign in':'보고자 로그인','Administrator sign in':'관리자 로그인','Request reporter access':'보고자 액세스 요청','Request access':'액세스 요청','Already have an account? Sign in':'계정이 있나요? 로그인','Module':'모듈','Description':'설명','Assigned to':'담당자','Not assigned':'미할당','Issue title':'이슈 제목','General':'일반','Other…':'기타…','Optional':'선택 사항','Due by date':'마감일','Due by time':'마감 시간','Save status':'상태 저장','Update status':'상태 업데이트','Attachments':'첨부 파일','Activity history':'활동 기록','Add comment':'댓글 추가','Share issue':'이슈 공유','Edit issue':'이슈 편집','Delete issue':'이슈 삭제','Back':'뒤로','Post comment':'댓글 게시','Save triage':'트리아지 저장','Show more issues':'이슈 더 보기'
  },
  pt: {
    'Issue tracker':'Rastreador de problemas','Workspace':'Espaço de trabalho','Administration':'Administração','Overview':'Visão geral','All issues':'Todos os problemas','My reports':'Meus relatos','User management':'Gestão de usuários','API access':'Acesso à API','Site management':'Gestão do site','Account security':'Segurança da conta','Settings':'Configurações','Open another workspace':'Abrir outro espaço','Testing workspace':'Espaço de testes','Sample workspace':'Espaço de exemplo','Project sign-in':'Entrar no projeto','Guest user':'Visitante','Workspace preview':'Prévia do espaço','Sign out':'Sair','Sign in':'Entrar','Toggle menu':'Alternar menu','Report issue':'Relatar problema','Workspace overview':'Visão geral do espaço','Monitor issues and testing progress across your workspace.':'Monitore problemas e o progresso dos testes.','Total issues':'Total de problemas','Open issues':'Problemas abertos','In progress':'Em andamento','Resolved':'Resolvidos','All reported issues':'Todos os problemas relatados','Awaiting work':'Aguardando trabalho','Currently being worked on':'Em tratamento','Fixed and closed':'Corrigidos e fechados','Issue activity':'Atividade dos problemas','Reported and resolved issues over time':'Problemas relatados e resolvidos ao longo do tempo','Status breakdown':'Detalhamento por status','Issues by current status':'Problemas por status atual','Recent issues':'Problemas recentes','View all':'Ver todos','Issue':'Problema','Status':'Status','Priority':'Prioridade','Reporter':'Relator','Assignee':'Responsável','Reported':'Relatado','Open':'Aberto','Fixed':'Corrigido','Closed':'Fechado','High':'Alta','Medium':'Média','Low':'Baixa','Unassigned':'Não atribuído','No issues found':'Nenhum problema encontrado','Adjust the search or filters.':'Ajuste a busca ou os filtros.','Reported issues will appear here.':'Os problemas relatados aparecerão aqui.','Review and track issues across the testing workspace.':'Revise e acompanhe problemas no espaço de testes.','Issues you have reported to the workspace.':'Problemas que você relatou.','Search issues':'Buscar problemas','Search issues…':'Buscar problemas…','All statuses':'Todos os status','All priorities':'Todas as prioridades','All assignments':'Todas as atribuições','Assigned to me':'Atribuídos a mim','Newest first':'Mais recentes','Recently updated':'Atualizados recentemente','Highest priority':'Maior prioridade','Display language':'Idioma de exibição','Browser default':'Padrão do navegador','Use browser language':'Usar idioma do navegador','Language preference':'Preferência de idioma','Choose the language used for this issue tracker.':'Escolha o idioma deste rastreador de problemas.','Save settings':'Salvar configurações','Cancel':'Cancelar','Settings saved':'Configurações salvas','Close':'Fechar','Retry':'Tentar novamente','Name':'Nome','Email':'E-mail','Password':'Senha','Name or email':'Nome ou e-mail','Reporter sign in':'Entrada do relator','Administrator sign in':'Entrada do administrador','Request reporter access':'Solicitar acesso de relator','Request access':'Solicitar acesso','Already have an account? Sign in':'Já tem uma conta? Entre','Module':'Módulo','Description':'Descrição','Assigned to':'Atribuído a','Not assigned':'Não atribuído','Issue title':'Título do problema','General':'Geral','Other…':'Outro…','Optional':'Opcional','Due by date':'Data limite','Due by time':'Hora limite','Save status':'Salvar status','Update status':'Atualizar status','Attachments':'Anexos','Activity history':'Histórico de atividades','Add comment':'Adicionar comentário','Share issue':'Compartilhar problema','Edit issue':'Editar problema','Delete issue':'Excluir problema','Back':'Voltar','Post comment':'Publicar comentário','Save triage':'Salvar triagem','Show more issues':'Mostrar mais problemas'
  },
  ar: {
    'Issue tracker':'متتبع المشكلات','Workspace':'مساحة العمل','Administration':'الإدارة','Overview':'نظرة عامة','All issues':'كل المشكلات','My reports':'بلاغاتي','User management':'إدارة المستخدمين','API access':'الوصول إلى API','Site management':'إدارة الموقع','Account security':'أمان الحساب','Settings':'الإعدادات','Open another workspace':'فتح مساحة عمل أخرى','Testing workspace':'مساحة عمل الاختبار','Sample workspace':'مساحة عمل تجريبية','Project sign-in':'تسجيل دخول المشروع','Guest user':'مستخدم زائر','Workspace preview':'معاينة مساحة العمل','Sign out':'تسجيل الخروج','Sign in':'تسجيل الدخول','Toggle menu':'تبديل القائمة','Report issue':'الإبلاغ عن مشكلة','Workspace overview':'نظرة عامة على مساحة العمل','Monitor issues and testing progress across your workspace.':'راقب المشكلات وتقدم الاختبار في مساحة العمل.','Total issues':'إجمالي المشكلات','Open issues':'المشكلات المفتوحة','In progress':'قيد التنفيذ','Resolved':'تم حلها','All reported issues':'كل المشكلات المبلغ عنها','Awaiting work':'بانتظار العمل','Currently being worked on':'يجري العمل عليها','Fixed and closed':'تم إصلاحها وإغلاقها','Issue activity':'نشاط المشكلات','Reported and resolved issues over time':'المشكلات المبلغ عنها والمحلولة بمرور الوقت','Status breakdown':'تفصيل الحالة','Issues by current status':'المشكلات حسب الحالة الحالية','Recent issues':'المشكلات الأخيرة','View all':'عرض الكل','Issue':'المشكلة','Status':'الحالة','Priority':'الأولوية','Reporter':'المبلّغ','Assignee':'المسؤول','Reported':'تاريخ البلاغ','Open':'مفتوحة','Fixed':'تم إصلاحها','Closed':'مغلقة','High':'عالية','Medium':'متوسطة','Low':'منخفضة','Unassigned':'غير معيّنة','No issues found':'لم يتم العثور على مشكلات','Adjust the search or filters.':'عدّل البحث أو عوامل التصفية.','Reported issues will appear here.':'ستظهر المشكلات المبلغ عنها هنا.','Review and track issues across the testing workspace.':'راجع المشكلات وتتبعها في مساحة الاختبار.','Issues you have reported to the workspace.':'المشكلات التي أبلغت عنها.','Search issues':'البحث عن مشكلات','Search issues…':'البحث عن مشكلات…','All statuses':'كل الحالات','All priorities':'كل الأولويات','All assignments':'كل التعيينات','Assigned to me':'معيّنة لي','Newest first':'الأحدث أولاً','Recently updated':'المحدّثة مؤخراً','Highest priority':'الأعلى أولوية','Display language':'لغة العرض','Browser default':'لغة المتصفح الافتراضية','Use browser language':'استخدام لغة المتصفح','Language preference':'تفضيل اللغة','Choose the language used for this issue tracker.':'اختر لغة متتبع المشكلات هذا.','Save settings':'حفظ الإعدادات','Cancel':'إلغاء','Settings saved':'تم حفظ الإعدادات','Close':'إغلاق','Retry':'إعادة المحاولة','Name':'الاسم','Email':'البريد الإلكتروني','Password':'كلمة المرور','Name or email':'الاسم أو البريد الإلكتروني','Reporter sign in':'دخول المبلّغ','Administrator sign in':'دخول المسؤول','Request reporter access':'طلب وصول كمبلّغ','Request access':'طلب الوصول','Already have an account? Sign in':'لديك حساب؟ سجّل الدخول','Module':'الوحدة','Description':'الوصف','Assigned to':'معيّنة إلى','Not assigned':'غير معيّنة','Issue title':'عنوان المشكلة','General':'عام','Other…':'أخرى…','Optional':'اختياري','Due by date':'تاريخ الاستحقاق','Due by time':'وقت الاستحقاق','Save status':'حفظ الحالة','Update status':'تحديث الحالة','Attachments':'المرفقات','Activity history':'سجل النشاط','Add comment':'إضافة تعليق','Share issue':'مشاركة المشكلة','Edit issue':'تعديل المشكلة','Delete issue':'حذف المشكلة','Back':'رجوع','Post comment':'نشر التعليق','Save triage':'حفظ الفرز','Show more issues':'عرض مشكلات إضافية'
  },
  hi: {
    'Issue tracker':'समस्या ट्रैकर','Workspace':'कार्यस्थान','Administration':'प्रशासन','Overview':'अवलोकन','All issues':'सभी समस्याएँ','My reports':'मेरी रिपोर्ट','User management':'उपयोगकर्ता प्रबंधन','API access':'API पहुँच','Site management':'साइट प्रबंधन','Account security':'खाता सुरक्षा','Settings':'सेटिंग','Open another workspace':'दूसरा कार्यस्थान खोलें','Testing workspace':'परीक्षण कार्यस्थान','Sample workspace':'नमूना कार्यस्थान','Project sign-in':'प्रोजेक्ट साइन इन','Guest user':'अतिथि उपयोगकर्ता','Workspace preview':'कार्यस्थान पूर्वावलोकन','Sign out':'साइन आउट','Sign in':'साइन इन','Toggle menu':'मेनू खोलें/बंद करें','Report issue':'समस्या रिपोर्ट करें','Workspace overview':'कार्यस्थान अवलोकन','Monitor issues and testing progress across your workspace.':'अपने कार्यस्थान में समस्याओं और परीक्षण प्रगति पर नज़र रखें।','Total issues':'कुल समस्याएँ','Open issues':'खुली समस्याएँ','In progress':'प्रगति में','Resolved':'हल हो गईं','All reported issues':'सभी रिपोर्ट की गई समस्याएँ','Awaiting work':'काम की प्रतीक्षा','Currently being worked on':'अभी काम चल रहा है','Fixed and closed':'ठीक और बंद','Issue activity':'समस्या गतिविधि','Reported and resolved issues over time':'समय के साथ रिपोर्ट और हल हुई समस्याएँ','Status breakdown':'स्थिति विवरण','Issues by current status':'वर्तमान स्थिति के अनुसार समस्याएँ','Recent issues':'हाल की समस्याएँ','View all':'सभी देखें','Issue':'समस्या','Status':'स्थिति','Priority':'प्राथमिकता','Reporter':'रिपोर्टर','Assignee':'जिम्मेदार','Reported':'रिपोर्ट की गई','Open':'खुली','Fixed':'ठीक की गई','Closed':'बंद','High':'उच्च','Medium':'मध्यम','Low':'कम','Unassigned':'असाइन नहीं','No issues found':'कोई समस्या नहीं मिली','Adjust the search or filters.':'खोज या फ़िल्टर बदलें।','Reported issues will appear here.':'रिपोर्ट की गई समस्याएँ यहाँ दिखेंगी।','Review and track issues across the testing workspace.':'परीक्षण कार्यस्थान की समस्याओं की समीक्षा और ट्रैकिंग करें।','Issues you have reported to the workspace.':'आपके द्वारा रिपोर्ट की गई समस्याएँ।','Search issues':'समस्याएँ खोजें','Search issues…':'समस्याएँ खोजें…','All statuses':'सभी स्थितियाँ','All priorities':'सभी प्राथमिकताएँ','All assignments':'सभी असाइनमेंट','Assigned to me':'मुझे असाइन','Newest first':'नई पहले','Recently updated':'हाल में अपडेट','Highest priority':'उच्चतम प्राथमिकता','Display language':'दिखाने की भाषा','Browser default':'ब्राउज़र डिफ़ॉल्ट','Use browser language':'ब्राउज़र की भाषा उपयोग करें','Language preference':'भाषा प्राथमिकता','Choose the language used for this issue tracker.':'इस समस्या ट्रैकर की भाषा चुनें।','Save settings':'सेटिंग सहेजें','Cancel':'रद्द करें','Settings saved':'सेटिंग सहेजी गई','Close':'बंद करें','Retry':'फिर कोशिश करें','Name':'नाम','Email':'ईमेल','Password':'पासवर्ड','Name or email':'नाम या ईमेल','Reporter sign in':'रिपोर्टर साइन इन','Administrator sign in':'व्यवस्थापक साइन इन','Request reporter access':'रिपोर्टर पहुँच का अनुरोध','Request access':'पहुँच का अनुरोध','Already have an account? Sign in':'पहले से खाता है? साइन इन करें','Module':'मॉड्यूल','Description':'विवरण','Assigned to':'इन्हें असाइन','Not assigned':'असाइन नहीं','Issue title':'समस्या शीर्षक','General':'सामान्य','Other…':'अन्य…','Optional':'वैकल्पिक','Due by date':'नियत तारीख','Due by time':'नियत समय','Save status':'स्थिति सहेजें','Update status':'स्थिति अपडेट करें','Attachments':'अटैचमेंट','Activity history':'गतिविधि इतिहास','Add comment':'टिप्पणी जोड़ें','Share issue':'समस्या साझा करें','Edit issue':'समस्या संपादित करें','Delete issue':'समस्या हटाएँ','Back':'वापस','Post comment':'टिप्पणी पोस्ट करें','Save triage':'ट्रायेज सहेजें','Show more issues':'और समस्याएँ दिखाएँ'
  }
};

export const issueFlowKeys = [
  'TESTING WORKSPACE','{workspace} overview','View {count} {label}','Activity period','Last {days} days',
  '{date}: {reported} reported, {resolved} resolved','Daily reported issues: {reported}. Daily resolutions: {resolved}.',
  'Due by','Filter by status','Resolved (Fixed and Closed)','Filter by priority','Filter by assignment','Sort issues',
  'Report an issue','Summarize the issue','What happened? Include steps to reproduce and the expected result.',
  'Web','iOS','Android','Public','Staff access','Admin access','Custom module',
  'This issue is part of the sample workspace.','{priority} priority','Fix comment (required)',
  'Explain how the issue was fixed or what caused it.','Comment','Choose an active assignee',
  'Choose attachments','Drop files here or choose files','Selected attachments',
  'Up to 10 files, {batch} MB combined. Files and images up to 5 MB each. MP4 or WebM videos up to {video} MB each.',
  'Remove','{count} attachment selected.','{count} attachments selected.','Choose up to 10 files per upload.',
  '{name} is empty.','{name} exceeds the {limit} MB limit.','Attachments exceed {limit} MB combined.',
  'No files added. {problem}','Remove {name}','commented','deleted the issue','updated triage',
  'added resolution evidence','reported the issue','set status to {status}','{count} attachment','{count} attachments',
  'At least 10 characters','Current password','New password','Administrator setup key','Project sign-in link',
  'Issue link','Copy link','Sign in to {workspace}','Share {issue}','Delete {issue}','Reload issue','Issues',
  'Backend','Database','Cache/Redis','Load Balancer',
  'AI analyze to determine Module & Priority...','Enter a title and description first.','Analyzing…','Module and priority updated.','AI analysis is unavailable. Please try again later.'
];

const issueFlowTranslations = {
  'zh-CN': ['测试工作区','{workspace} 概览','查看 {count} 个{label}','活动时间范围','最近 {days} 天','{date}：报告 {reported} 个，解决 {resolved} 个','每日报告问题：{reported}。每日解决问题：{resolved}。','截止时间','按状态筛选','已解决（已修复和已关闭）','按优先级筛选','按分配筛选','问题排序','报告问题','概述问题','发生了什么？请包含复现步骤和预期结果。','网页','iOS','Android','公开','员工访问','管理员访问','自定义模块','此问题属于示例工作区。','{priority}优先级','修复说明（必填）','请说明问题如何修复或问题原因。','评论','请选择有效的负责人','选择附件','将文件拖到此处或选择文件','已选附件','最多 10 个文件，共 {batch} MB。文件和图片每个最多 5 MB，MP4 或 WebM 视频每个最多 {video} MB。','移除','已选择 {count} 个附件。','已选择 {count} 个附件。','每次最多选择 10 个文件。','{name} 是空文件。','{name} 超过 {limit} MB 限制。','附件总大小超过 {limit} MB。','未添加文件。{problem}','移除 {name}','发表了评论','删除了问题','更新了分诊','添加了解决证据','报告了问题','将状态设为{status}','{count} 个附件','{count} 个附件','至少 10 个字符','当前密码','新密码','管理员设置密钥','项目登录链接','问题链接','复制链接','登录 {workspace}','分享 {issue}','删除 {issue}','重新加载问题','问题','后端','数据库','缓存/Redis','负载均衡器','使用 AI 分析并选择模块和优先级…','请先输入标题和描述。','正在分析…','模块和优先级已更新。','AI 分析暂时不可用。请稍后重试。'],
  'zh-TW': ['測試工作區','{workspace} 總覽','檢視 {count} 個{label}','活動時間範圍','最近 {days} 天','{date}：回報 {reported} 個，解決 {resolved} 個','每日回報問題：{reported}。每日解決問題：{resolved}。','截止時間','依狀態篩選','已解決（已修正與已關閉）','依優先順序篩選','依指派篩選','問題排序','回報問題','概述問題','發生了什麼？請包含重現步驟與預期結果。','網頁','iOS','Android','公開','員工存取','管理員存取','自訂模組','此問題屬於範例工作區。','{priority}優先順序','修正說明（必填）','請說明問題如何修正或問題原因。','留言','請選擇有效的負責人','選擇附件','將檔案拖到此處或選擇檔案','已選附件','最多 10 個檔案，共 {batch} MB。檔案與圖片每個最多 5 MB，MP4 或 WebM 影片每個最多 {video} MB。','移除','已選擇 {count} 個附件。','已選擇 {count} 個附件。','每次最多選擇 10 個檔案。','{name} 是空檔案。','{name} 超過 {limit} MB 限制。','附件總大小超過 {limit} MB。','未新增檔案。{problem}','移除 {name}','新增了留言','刪除了問題','更新了分流','新增了解決證據','回報了問題','將狀態設為{status}','{count} 個附件','{count} 個附件','至少 10 個字元','目前密碼','新密碼','管理員設定金鑰','專案登入連結','問題連結','複製連結','登入 {workspace}','分享 {issue}','刪除 {issue}','重新載入問題','問題','後端','資料庫','快取/Redis','負載平衡器','使用 AI 分析並選擇模組和優先順序…','請先輸入標題和說明。','分析中…','已更新模組和優先順序。','AI 分析暫時無法使用。請稍後再試。'],
  de: ['TEST-ARBEITSBEREICH','Übersicht für {workspace}','{count} {label} anzeigen','Aktivitätszeitraum','Letzte {days} Tage','{date}: {reported} gemeldet, {resolved} gelöst','Täglich gemeldete Issues: {reported}. Tägliche Lösungen: {resolved}.','Fällig bis','Nach Status filtern','Gelöst (behoben und geschlossen)','Nach Priorität filtern','Nach Zuweisung filtern','Issues sortieren','Issue melden','Issue zusammenfassen','Was ist passiert? Beschreiben Sie Schritte zur Reproduktion und das erwartete Ergebnis.','Web','iOS','Android','Öffentlich','Mitarbeiterzugriff','Administratorzugriff','Benutzerdefiniertes Modul','Dieses Issue gehört zum Beispiel-Arbeitsbereich.','Priorität {priority}','Behebungskommentar (erforderlich)','Erklären Sie, wie das Issue behoben wurde oder wodurch es verursacht wurde.','Kommentar','Aktive zuständige Person auswählen','Anhänge auswählen','Dateien hier ablegen oder Dateien auswählen','Ausgewählte Anhänge','Bis zu 10 Dateien, zusammen {batch} MB. Dateien und Bilder bis 5 MB, MP4- oder WebM-Videos bis {video} MB.','Entfernen','{count} Anhang ausgewählt.','{count} Anhänge ausgewählt.','Wählen Sie bis zu 10 Dateien pro Upload.','{name} ist leer.','{name} überschreitet das Limit von {limit} MB.','Anhänge überschreiten zusammen {limit} MB.','Keine Dateien hinzugefügt. {problem}','{name} entfernen','kommentierte','löschte das Issue','aktualisierte die Triage','fügte Lösungsnachweise hinzu','meldete das Issue','setzte den Status auf {status}','{count} Anhang','{count} Anhänge','Mindestens 10 Zeichen','Aktuelles Passwort','Neues Passwort','Administrator-Einrichtungsschlüssel','Projekt-Anmeldelink','Issue-Link','Link kopieren','Bei {workspace} anmelden','{issue} teilen','{issue} löschen','Issue neu laden','Issues','Backend','Datenbank','Cache/Redis','Lastverteiler','Modul und Priorität mit KI bestimmen…','Geben Sie zuerst einen Titel und eine Beschreibung ein.','Analyse läuft…','Modul und Priorität wurden aktualisiert.','Die KI-Analyse ist derzeit nicht verfügbar. Versuchen Sie es später erneut.'],
  fr: ['ESPACE DE TEST','Vue d’ensemble de {workspace}','Voir {count} {label}','Période d’activité','{days} derniers jours','{date} : {reported} signalés, {resolved} résolus','Problèmes signalés chaque jour : {reported}. Résolutions quotidiennes : {resolved}.','Échéance','Filtrer par état','Résolu (corrigé et fermé)','Filtrer par priorité','Filtrer par attribution','Trier les problèmes','Signaler un problème','Résumez le problème','Que s’est-il passé ? Indiquez les étapes de reproduction et le résultat attendu.','Web','iOS','Android','Public','Accès du personnel','Accès administrateur','Module personnalisé','Ce problème appartient à l’espace d’exemple.','Priorité {priority}','Commentaire de correction (obligatoire)','Expliquez comment le problème a été corrigé ou ce qui l’a causé.','Commentaire','Choisissez un responsable actif','Choisir des pièces jointes','Déposez les fichiers ici ou choisissez des fichiers','Pièces jointes sélectionnées','Jusqu’à 10 fichiers, {batch} Mo au total. Fichiers et images jusqu’à 5 Mo chacun. Vidéos MP4 ou WebM jusqu’à {video} Mo chacune.','Supprimer','{count} pièce jointe sélectionnée.','{count} pièces jointes sélectionnées.','Choisissez jusqu’à 10 fichiers par envoi.','{name} est vide.','{name} dépasse la limite de {limit} Mo.','Les pièces jointes dépassent {limit} Mo au total.','Aucun fichier ajouté. {problem}','Supprimer {name}','a commenté','a supprimé le problème','a mis à jour le triage','a ajouté une preuve de résolution','a signalé le problème','a défini l’état sur {status}','{count} pièce jointe','{count} pièces jointes','Au moins 10 caractères','Mot de passe actuel','Nouveau mot de passe','Clé de configuration administrateur','Lien de connexion au projet','Lien du problème','Copier le lien','Se connecter à {workspace}','Partager {issue}','Supprimer {issue}','Recharger le problème','Problèmes','Backend','Base de données','Cache/Redis','Répartiteur de charge','Déterminer le module et la priorité avec l’IA…','Saisissez d’abord un titre et une description.','Analyse en cours…','Le module et la priorité ont été mis à jour.','L’analyse par IA est indisponible. Réessayez plus tard.'],
  es: ['ESPACIO DE PRUEBAS','Resumen de {workspace}','Ver {count} {label}','Período de actividad','Últimos {days} días','{date}: {reported} informadas, {resolved} resueltas','Incidencias informadas por día: {reported}. Resoluciones diarias: {resolved}.','Fecha límite','Filtrar por estado','Resuelta (corregida y cerrada)','Filtrar por prioridad','Filtrar por asignación','Ordenar incidencias','Informar de una incidencia','Resume la incidencia','¿Qué ocurrió? Incluye los pasos para reproducirla y el resultado esperado.','Web','iOS','Android','Público','Acceso del personal','Acceso de administrador','Módulo personalizado','Esta incidencia forma parte del espacio de ejemplo.','Prioridad {priority}','Comentario de corrección (obligatorio)','Explica cómo se corrigió la incidencia o qué la causó.','Comentario','Elige un responsable activo','Elegir adjuntos','Arrastra archivos aquí o elige archivos','Adjuntos seleccionados','Hasta 10 archivos, {batch} MB en total. Archivos e imágenes de hasta 5 MB cada uno. Vídeos MP4 o WebM de hasta {video} MB cada uno.','Quitar','{count} adjunto seleccionado.','{count} adjuntos seleccionados.','Elige hasta 10 archivos por carga.','{name} está vacío.','{name} supera el límite de {limit} MB.','Los adjuntos superan {limit} MB en total.','No se añadieron archivos. {problem}','Quitar {name}','comentó','eliminó la incidencia','actualizó el triaje','añadió pruebas de resolución','informó de la incidencia','cambió el estado a {status}','{count} adjunto','{count} adjuntos','Al menos 10 caracteres','Contraseña actual','Nueva contraseña','Clave de configuración del administrador','Enlace de acceso al proyecto','Enlace de la incidencia','Copiar enlace','Iniciar sesión en {workspace}','Compartir {issue}','Eliminar {issue}','Recargar incidencia','Incidencias','Backend','Base de datos','Caché/Redis','Balanceador de carga','Determinar el módulo y la prioridad con IA…','Introduce primero un título y una descripción.','Analizando…','Se han actualizado el módulo y la prioridad.','El análisis con IA no está disponible. Inténtalo de nuevo más tarde.'],
  ms: ['RUANG KERJA UJIAN','Gambaran keseluruhan {workspace}','Lihat {count} {label}','Tempoh aktiviti','{days} hari terakhir','{date}: {reported} dilaporkan, {resolved} diselesaikan','Isu harian dilaporkan: {reported}. Penyelesaian harian: {resolved}.','Tarikh akhir','Tapis mengikut status','Diselesaikan (dibaiki dan ditutup)','Tapis mengikut keutamaan','Tapis mengikut tugasan','Isih isu','Laporkan isu','Ringkaskan isu','Apakah yang berlaku? Sertakan langkah untuk menghasilkan semula dan hasil yang dijangka.','Web','iOS','Android','Awam','Akses kakitangan','Akses pentadbir','Modul tersuai','Isu ini ialah sebahagian daripada ruang kerja contoh.','Keutamaan {priority}','Ulasan pembaikan (diperlukan)','Terangkan cara isu dibaiki atau puncanya.','Ulasan','Pilih penerima tugas yang aktif','Pilih lampiran','Lepaskan fail di sini atau pilih fail','Lampiran dipilih','Sehingga 10 fail, gabungan {batch} MB. Fail dan imej sehingga 5 MB setiap satu. Video MP4 atau WebM sehingga {video} MB setiap satu.','Alih keluar','{count} lampiran dipilih.','{count} lampiran dipilih.','Pilih sehingga 10 fail bagi setiap muat naik.','{name} kosong.','{name} melebihi had {limit} MB.','Lampiran melebihi gabungan {limit} MB.','Tiada fail ditambah. {problem}','Alih keluar {name}','mengulas','memadamkan isu','mengemas kini triage','menambah bukti penyelesaian','melaporkan isu','menetapkan status kepada {status}','{count} lampiran','{count} lampiran','Sekurang-kurangnya 10 aksara','Kata laluan semasa','Kata laluan baharu','Kunci persediaan pentadbir','Pautan log masuk projek','Pautan isu','Salin pautan','Log masuk ke {workspace}','Kongsi {issue}','Padam {issue}','Muat semula isu','Isu','Bahagian pelayan','Pangkalan data','Cache/Redis','Pengimbang beban','Tentukan modul dan keutamaan dengan AI…','Masukkan tajuk dan penerangan dahulu.','Sedang menganalisis…','Modul dan keutamaan telah dikemas kini.','Analisis AI tidak tersedia. Sila cuba lagi kemudian.'],
  ja: ['テストワークスペース','{workspace} の概要','{label}を {count} 件表示','アクティビティ期間','過去 {days} 日間','{date}: 報告 {reported} 件、解決 {resolved} 件','日別の報告件数: {reported}。日別の解決件数: {resolved}。','期限','ステータスで絞り込む','解決済み（修正済み・クローズ済み）','優先度で絞り込む','割り当てで絞り込む','課題を並べ替える','課題を報告','課題の概要','何が起きましたか？再現手順と期待される結果を記載してください。','Web','iOS','Android','公開','スタッフアクセス','管理者アクセス','カスタムモジュール','この課題はサンプルワークスペースのものです。','優先度: {priority}','修正コメント（必須）','課題をどのように修正したか、または原因を説明してください。','コメント','有効な担当者を選択','添付ファイルを選択','ここにファイルをドロップするか、ファイルを選択','選択した添付ファイル','最大10ファイル、合計 {batch} MB。ファイルと画像は各5 MBまで、MP4またはWebM動画は各 {video} MBまで。','削除','添付ファイルを {count} 件選択しました。','添付ファイルを {count} 件選択しました。','1回のアップロードで最大10ファイルを選択してください。','{name} は空です。','{name} は {limit} MBの上限を超えています。','添付ファイルの合計が {limit} MBを超えています。','ファイルは追加されませんでした。{problem}','{name} を削除','がコメントしました','が課題を削除しました','がトリアージを更新しました','が解決の証拠を追加しました','が課題を報告しました','がステータスを「{status}」に設定しました','添付ファイル {count} 件','添付ファイル {count} 件','10文字以上','現在のパスワード','新しいパスワード','管理者セットアップキー','プロジェクトログインリンク','課題リンク','リンクをコピー','{workspace} にログイン','{issue} を共有','{issue} を削除','課題を再読み込み','課題','バックエンド','データベース','キャッシュ/Redis','ロードバランサー','AI でモジュールと優先度を判定…','先にタイトルと説明を入力してください。','分析中…','モジュールと優先度を更新しました。','AI 分析を利用できません。しばらくしてからもう一度お試しください。'],
  ko: ['테스트 작업 공간','{workspace} 개요','{label} {count}개 보기','활동 기간','최근 {days}일','{date}: {reported}개 보고, {resolved}개 해결','일별 보고 이슈: {reported}. 일별 해결: {resolved}.','기한','상태별 필터','해결됨(수정 및 종료)','우선순위별 필터','할당별 필터','이슈 정렬','이슈 보고','이슈 요약','무슨 일이 있었나요? 재현 단계와 예상 결과를 포함하세요.','웹','iOS','Android','공개','직원 액세스','관리자 액세스','사용자 지정 모듈','이 이슈는 샘플 작업 공간의 일부입니다.','{priority} 우선순위','수정 설명(필수)','이슈를 어떻게 수정했는지 또는 원인이 무엇인지 설명하세요.','댓글','활성 담당자 선택','첨부 파일 선택','여기에 파일을 놓거나 파일 선택','선택한 첨부 파일','최대 10개 파일, 합계 {batch}MB. 파일과 이미지는 각각 5MB, MP4 또는 WebM 동영상은 각각 {video}MB까지 가능합니다.','제거','첨부 파일 {count}개를 선택했습니다.','첨부 파일 {count}개를 선택했습니다.','업로드당 최대 10개 파일을 선택하세요.','{name} 파일이 비어 있습니다.','{name} 파일이 {limit}MB 제한을 초과합니다.','첨부 파일 합계가 {limit}MB를 초과합니다.','파일이 추가되지 않았습니다. {problem}','{name} 제거','댓글을 남김','이슈를 삭제함','분류를 업데이트함','해결 증거를 추가함','이슈를 보고함','상태를 {status}(으)로 설정함','첨부 파일 {count}개','첨부 파일 {count}개','10자 이상','현재 비밀번호','새 비밀번호','관리자 설정 키','프로젝트 로그인 링크','이슈 링크','링크 복사','{workspace}에 로그인','{issue} 공유','{issue} 삭제','이슈 다시 불러오기','이슈','백엔드','데이터베이스','캐시/Redis','로드 밸런서','AI로 모듈 및 우선순위 결정…','먼저 제목과 설명을 입력하세요.','분석 중…','모듈과 우선순위가 업데이트되었습니다.','AI 분석을 사용할 수 없습니다. 나중에 다시 시도하세요.'],
  pt: ['ESPAÇO DE TESTE','Visão geral de {workspace}','Ver {count} {label}','Período de atividade','Últimos {days} dias','{date}: {reported} reportados, {resolved} resolvidos','Problemas reportados por dia: {reported}. Resoluções diárias: {resolved}.','Prazo','Filtrar por estado','Resolvido (corrigido e fechado)','Filtrar por prioridade','Filtrar por atribuição','Ordenar problemas','Reportar um problema','Resuma o problema','O que aconteceu? Inclua os passos para reproduzir e o resultado esperado.','Web','iOS','Android','Público','Acesso da equipa','Acesso de administrador','Módulo personalizado','Este problema faz parte do espaço de exemplo.','Prioridade {priority}','Comentário da correção (obrigatório)','Explique como o problema foi corrigido ou o que o causou.','Comentário','Escolha um responsável ativo','Escolher anexos','Largue os ficheiros aqui ou escolha ficheiros','Anexos selecionados','Até 10 ficheiros, {batch} MB no total. Ficheiros e imagens até 5 MB cada. Vídeos MP4 ou WebM até {video} MB cada.','Remover','{count} anexo selecionado.','{count} anexos selecionados.','Escolha até 10 ficheiros por envio.','{name} está vazio.','{name} excede o limite de {limit} MB.','Os anexos excedem {limit} MB no total.','Nenhum ficheiro adicionado. {problem}','Remover {name}','comentou','eliminou o problema','atualizou a triagem','adicionou provas da resolução','reportou o problema','definiu o estado como {status}','{count} anexo','{count} anexos','Pelo menos 10 caracteres','Palavra-passe atual','Nova palavra-passe','Chave de configuração do administrador','Ligação de início de sessão do projeto','Ligação do problema','Copiar ligação','Iniciar sessão em {workspace}','Partilhar {issue}','Eliminar {issue}','Recarregar problema','Problemas','Backend','Banco de dados','Cache/Redis','Balanceador de carga','Determinar o módulo e a prioridade com IA…','Insira primeiro um título e uma descrição.','Analisando…','O módulo e a prioridade foram atualizados.','A análise por IA está indisponível. Tente novamente mais tarde.'],
  ar: ['مساحة عمل الاختبار','نظرة عامة على {workspace}','عرض {count} {label}','فترة النشاط','آخر {days} أيام','{date}: تم الإبلاغ عن {reported} وحل {resolved}','المشكلات المبلغ عنها يوميًا: {reported}. الحلول اليومية: {resolved}.','موعد الاستحقاق','تصفية حسب الحالة','تم الحل (تم الإصلاح والإغلاق)','تصفية حسب الأولوية','تصفية حسب التعيين','ترتيب المشكلات','الإبلاغ عن مشكلة','لخّص المشكلة','ماذا حدث؟ أدرج خطوات إعادة المشكلة والنتيجة المتوقعة.','الويب','iOS','Android','عام','وصول الموظفين','وصول المسؤول','وحدة مخصصة','هذه المشكلة جزء من مساحة العمل النموذجية.','الأولوية {priority}','تعليق الإصلاح (مطلوب)','اشرح كيف تم إصلاح المشكلة أو سببها.','تعليق','اختر مسؤولًا نشطًا','اختيار المرفقات','أسقط الملفات هنا أو اختر ملفات','المرفقات المحددة','حتى 10 ملفات، بإجمالي {batch} م.ب. الملفات والصور حتى 5 م.ب لكل منها، وفيديوهات MP4 أو WebM حتى {video} م.ب لكل منها.','إزالة','تم تحديد مرفق واحد.','تم تحديد {count} مرفقات.','اختر حتى 10 ملفات لكل تحميل.','الملف {name} فارغ.','يتجاوز {name} حد {limit} م.ب.','تتجاوز المرفقات {limit} م.ب إجمالًا.','لم تتم إضافة ملفات. {problem}','إزالة {name}','أضاف تعليقًا','حذف المشكلة','حدّث الفرز','أضاف دليل الحل','أبلغ عن المشكلة','عيّن الحالة إلى {status}','مرفق واحد','{count} مرفقات','10 أحرف على الأقل','كلمة المرور الحالية','كلمة مرور جديدة','مفتاح إعداد المسؤول','رابط تسجيل دخول المشروع','رابط المشكلة','نسخ الرابط','تسجيل الدخول إلى {workspace}','مشاركة {issue}','حذف {issue}','إعادة تحميل المشكلة','المشكلات','الواجهة الخلفية','قاعدة البيانات','ذاكرة التخزين المؤقت/Redis','موازن الحمل','تحديد الوحدة والأولوية باستخدام الذكاء الاصطناعي…','أدخل العنوان والوصف أولًا.','جارٍ التحليل…','تم تحديث الوحدة والأولوية.','تحليل الذكاء الاصطناعي غير متاح. يُرجى المحاولة لاحقًا.'],
  hi: ['परीक्षण कार्यस्थान','{workspace} का अवलोकन','{count} {label} देखें','गतिविधि अवधि','पिछले {days} दिन','{date}: {reported} रिपोर्ट, {resolved} समाधान','प्रतिदिन रिपोर्ट की गई समस्याएँ: {reported}। प्रतिदिन समाधान: {resolved}।','नियत समय','स्थिति के अनुसार फ़िल्टर करें','हल किया गया (ठीक और बंद)','प्राथमिकता के अनुसार फ़िल्टर करें','असाइनमेंट के अनुसार फ़िल्टर करें','समस्याएँ क्रमबद्ध करें','समस्या रिपोर्ट करें','समस्या का सारांश दें','क्या हुआ? दोहराने के चरण और अपेक्षित परिणाम शामिल करें।','वेब','iOS','Android','सार्वजनिक','स्टाफ़ पहुँच','व्यवस्थापक पहुँच','कस्टम मॉड्यूल','यह समस्या नमूना कार्यस्थान का हिस्सा है।','{priority} प्राथमिकता','सुधार टिप्पणी (आवश्यक)','बताएँ कि समस्या कैसे ठीक हुई या इसका कारण क्या था।','टिप्पणी','सक्रिय असाइनी चुनें','अटैचमेंट चुनें','फ़ाइलें यहाँ छोड़ें या फ़ाइलें चुनें','चुने गए अटैचमेंट','अधिकतम 10 फ़ाइलें, कुल {batch} MB। फ़ाइलें और चित्र प्रत्येक 5 MB तक, MP4 या WebM वीडियो प्रत्येक {video} MB तक।','हटाएँ','{count} अटैचमेंट चुना गया।','{count} अटैचमेंट चुने गए।','प्रति अपलोड अधिकतम 10 फ़ाइलें चुनें।','{name} खाली है।','{name}, {limit} MB की सीमा से अधिक है।','अटैचमेंट कुल {limit} MB से अधिक हैं।','कोई फ़ाइल नहीं जोड़ी गई। {problem}','{name} हटाएँ','ने टिप्पणी की','ने समस्या हटाई','ने ट्राइएज अपडेट किया','ने समाधान प्रमाण जोड़ा','ने समस्या रिपोर्ट की','ने स्थिति {status} पर सेट की','{count} अटैचमेंट','{count} अटैचमेंट','कम से कम 10 वर्ण','वर्तमान पासवर्ड','नया पासवर्ड','व्यवस्थापक सेटअप कुंजी','प्रोजेक्ट साइन-इन लिंक','समस्या लिंक','लिंक कॉपी करें','{workspace} में साइन इन करें','{issue} साझा करें','{issue} हटाएँ','समस्या पुनः लोड करें','समस्याएँ','बैकएंड','डेटाबेस','कैश/Redis','लोड बैलेंसर','AI से मॉड्यूल और प्राथमिकता तय करें…','पहले शीर्षक और विवरण दर्ज करें।','विश्लेषण जारी है…','मॉड्यूल और प्राथमिकता अपडेट हो गए हैं।','AI विश्लेषण उपलब्ध नहीं है। कृपया बाद में फिर प्रयास करें।']
};

for (const [code, values] of Object.entries(issueFlowTranslations)) {
  if (values.length !== issueFlowKeys.length) throw Error('Incomplete issue-flow translations for '+code);
  Object.assign(dictionaries[code], Object.fromEntries(issueFlowKeys.map((key,index)=>[key,values[index]])));
}

export const labelAndPlaceholderKeys = [
  'Enter your project code','Unlimited','Your contracted rate','Attachment storage quota (MiB)','Change password',
  'Create account','Create workspace','Delete attachment','First project administrator','Make project-admin','Open workspace',
  'Reject request','Reset password','Return to reporter','Sign out everywhere','Workspaces','Available credits / month',
  'Expected requests / month','Monthly hosting estimate','Rates and assumptions','Refresh usage','Storage summary',
  'USD per excess credit (optional)','Administrator email','Administrator name','Administrator password','Initial password',
  'Maximum size per video (MiB)','Project name','Workspace code','Workspace name'
];

const labelAndPlaceholderTranslations = {
  'zh-CN': ['输入项目代码','无限制','您的合同费率','附件存储配额 (MiB)','更改密码','创建账户','创建工作区','删除附件','首位项目管理员','设为项目管理员','打开工作区','拒绝申请','重置密码','恢复为报告人','从所有设备退出','工作区','每月可用额度','每月预期请求数','每月托管费用估算','费率和假设','刷新用量','存储摘要','每个超额额度的美元价格（可选）','管理员电子邮箱','管理员姓名','管理员密码','初始密码','每个视频的最大大小 (MiB)','项目名称','工作区代码','工作区名称'],
  'zh-TW': ['輸入專案代碼','無限制','您的合約費率','附件儲存配額 (MiB)','變更密碼','建立帳戶','建立工作區','刪除附件','首位專案管理員','設為專案管理員','開啟工作區','拒絕申請','重設密碼','恢復為回報者','從所有裝置登出','工作區','每月可用額度','每月預期要求數','每月代管費用估算','費率與假設','重新整理用量','儲存摘要','每個超額額度的美元價格（選填）','管理員電子郵件','管理員姓名','管理員密碼','初始密碼','每個影片的最大大小 (MiB)','專案名稱','工作區代碼','工作區名稱'],
  de: ['Projektcode eingeben','Unbegrenzt','Ihr Vertragspreis','Speicherquote für Anhänge (MiB)','Passwort ändern','Konto erstellen','Arbeitsbereich erstellen','Anhang löschen','Erster Projektadministrator','Zum Projektadministrator machen','Arbeitsbereich öffnen','Anfrage ablehnen','Passwort zurücksetzen','Zum Reporter zurückstufen','Überall abmelden','Arbeitsbereiche','Verfügbare Credits / Monat','Erwartete Anfragen / Monat','Monatliche Hosting-Schätzung','Preise und Annahmen','Nutzung aktualisieren','Speicherübersicht','USD pro überschrittenem Credit (optional)','Administrator-E-Mail','Administratorname','Administratorpasswort','Anfangspasswort','Maximale Größe pro Video (MiB)','Projektname','Arbeitsbereichscode','Arbeitsbereichsname'],
  fr: ['Saisissez le code du projet','Illimité','Votre tarif contractuel','Quota de stockage des pièces jointes (Mio)','Modifier le mot de passe','Créer un compte','Créer un espace','Supprimer la pièce jointe','Premier administrateur du projet','Nommer administrateur du projet','Ouvrir un espace','Rejeter la demande','Réinitialiser le mot de passe','Rétrograder en rapporteur','Se déconnecter partout','Espaces de travail','Crédits disponibles / mois','Requêtes prévues / mois','Estimation mensuelle de l’hébergement','Tarifs et hypothèses','Actualiser l’utilisation','Résumé du stockage','USD par crédit excédentaire (facultatif)','E-mail de l’administrateur','Nom de l’administrateur','Mot de passe de l’administrateur','Mot de passe initial','Taille maximale par vidéo (Mio)','Nom du projet','Code de l’espace','Nom de l’espace'],
  es: ['Introduce el código del proyecto','Sin límite','Tu tarifa contratada','Cuota de almacenamiento de adjuntos (MiB)','Cambiar contraseña','Crear cuenta','Crear espacio','Eliminar adjunto','Primer administrador del proyecto','Hacer administrador del proyecto','Abrir espacio','Rechazar solicitud','Restablecer contraseña','Devolver a informante','Cerrar sesión en todas partes','Espacios de trabajo','Créditos disponibles / mes','Solicitudes previstas / mes','Estimación mensual de alojamiento','Tarifas y supuestos','Actualizar uso','Resumen de almacenamiento','USD por crédito excedente (opcional)','Correo del administrador','Nombre del administrador','Contraseña del administrador','Contraseña inicial','Tamaño máximo por vídeo (MiB)','Nombre del proyecto','Código del espacio','Nombre del espacio'],
  ms: ['Masukkan kod projek anda','Tanpa had','Kadar kontrak anda','Kuota storan lampiran (MiB)','Tukar kata laluan','Cipta akaun','Cipta ruang kerja','Padam lampiran','Pentadbir projek pertama','Jadikan pentadbir projek','Buka ruang kerja','Tolak permintaan','Tetapkan semula kata laluan','Kembalikan kepada pelapor','Log keluar di semua tempat','Ruang kerja','Kredit tersedia / bulan','Permintaan dijangka / bulan','Anggaran pengehosan bulanan','Kadar dan andaian','Muat semula penggunaan','Ringkasan storan','USD bagi setiap kredit lebihan (pilihan)','E-mel pentadbir','Nama pentadbir','Kata laluan pentadbir','Kata laluan awal','Saiz maksimum setiap video (MiB)','Nama projek','Kod ruang kerja','Nama ruang kerja'],
  ja: ['プロジェクトコードを入力','無制限','契約料金','添付ファイルの保存上限 (MiB)','パスワードを変更','アカウントを作成','ワークスペースを作成','添付ファイルを削除','最初のプロジェクト管理者','プロジェクト管理者にする','ワークスペースを開く','申請を拒否','パスワードをリセット','報告者に戻す','すべての場所からサインアウト','ワークスペース','利用可能なクレジット / 月','予想リクエスト数 / 月','月間ホスティング見積もり','料金と前提条件','使用量を更新','ストレージの概要','超過クレジット単価（USD、任意）','管理者のメール','管理者名','管理者パスワード','初期パスワード','動画1本あたりの最大サイズ (MiB)','プロジェクト名','ワークスペースコード','ワークスペース名'],
  ko: ['프로젝트 코드 입력','무제한','계약 요금','첨부 파일 저장 한도 (MiB)','비밀번호 변경','계정 만들기','작업 공간 만들기','첨부 파일 삭제','첫 프로젝트 관리자','프로젝트 관리자로 지정','작업 공간 열기','요청 거부','비밀번호 재설정','보고자로 되돌리기','모든 곳에서 로그아웃','작업 공간','사용 가능한 크레딧 / 월','예상 요청 수 / 월','월간 호스팅 예상','요금 및 가정','사용량 새로고침','저장 공간 요약','초과 크레딧당 USD(선택 사항)','관리자 이메일','관리자 이름','관리자 비밀번호','초기 비밀번호','동영상당 최대 크기 (MiB)','프로젝트 이름','작업 공간 코드','작업 공간 이름'],
  pt: ['Introduza o código do projeto','Ilimitado','A sua tarifa contratada','Quota de armazenamento de anexos (MiB)','Alterar palavra-passe','Criar conta','Criar espaço','Eliminar anexo','Primeiro administrador do projeto','Tornar administrador do projeto','Abrir espaço','Rejeitar pedido','Redefinir palavra-passe','Voltar a repórter','Terminar sessão em todo o lado','Espaços de trabalho','Créditos disponíveis / mês','Pedidos esperados / mês','Estimativa mensal de alojamento','Tarifas e pressupostos','Atualizar utilização','Resumo do armazenamento','USD por crédito excedente (opcional)','E-mail do administrador','Nome do administrador','Palavra-passe do administrador','Palavra-passe inicial','Tamanho máximo por vídeo (MiB)','Nome do projeto','Código do espaço','Nome do espaço'],
  ar: ['أدخل رمز المشروع','غير محدود','سعرك التعاقدي','حصة تخزين المرفقات (MiB)','تغيير كلمة المرور','إنشاء حساب','إنشاء مساحة عمل','حذف المرفق','أول مسؤول للمشروع','تعيين مسؤول مشروع','فتح مساحة عمل','رفض الطلب','إعادة تعيين كلمة المرور','إعادة إلى مُبلّغ','تسجيل الخروج من كل مكان','مساحات العمل','الرصيد المتاح / شهر','الطلبات المتوقعة / شهر','تقدير الاستضافة الشهري','الأسعار والافتراضات','تحديث الاستخدام','ملخص التخزين','دولار لكل رصيد زائد (اختياري)','بريد المسؤول الإلكتروني','اسم المسؤول','كلمة مرور المسؤول','كلمة المرور الأولية','الحد الأقصى لحجم كل فيديو (MiB)','اسم المشروع','رمز مساحة العمل','اسم مساحة العمل'],
  hi: ['प्रोजेक्ट कोड दर्ज करें','असीमित','आपकी अनुबंधित दर','अटैचमेंट संग्रहण कोटा (MiB)','पासवर्ड बदलें','खाता बनाएँ','कार्यस्थान बनाएँ','अटैचमेंट हटाएँ','पहला प्रोजेक्ट व्यवस्थापक','प्रोजेक्ट व्यवस्थापक बनाएँ','कार्यस्थान खोलें','अनुरोध अस्वीकार करें','पासवर्ड रीसेट करें','रिपोर्टर पर वापस करें','हर जगह से साइन आउट करें','कार्यस्थान','उपलब्ध क्रेडिट / माह','अपेक्षित अनुरोध / माह','मासिक होस्टिंग अनुमान','दरें और मान्यताएँ','उपयोग रीफ़्रेश करें','संग्रहण सारांश','प्रति अतिरिक्त क्रेडिट USD (वैकल्पिक)','व्यवस्थापक ईमेल','व्यवस्थापक नाम','व्यवस्थापक पासवर्ड','प्रारंभिक पासवर्ड','प्रति वीडियो अधिकतम आकार (MiB)','प्रोजेक्ट नाम','कार्यस्थान कोड','कार्यस्थान नाम']
};

for (const [code, values] of Object.entries(labelAndPlaceholderTranslations)) {
  if (values.length !== labelAndPlaceholderKeys.length) throw Error('Incomplete label translations for '+code);
  Object.assign(dictionaries[code], Object.fromEntries(labelAndPlaceholderKeys.map((key,index)=>[key,values[index]])));
}

const documentationHeadingKeys = ['Authenticate your tool','Track and update issues','Record a verified fix'];
const documentationHeadingTranslations = {
  'zh-CN':['验证您的工具','跟踪和更新问题','记录已验证的修复'],
  'zh-TW':['驗證您的工具','追蹤及更新問題','記錄已驗證的修正'],
  de:['Tool authentifizieren','Issues verfolgen und aktualisieren','Verifizierte Behebung dokumentieren'],
  fr:['Authentifier votre outil','Suivre et mettre à jour les problèmes','Enregistrer une correction vérifiée'],
  es:['Autenticar la herramienta','Seguir y actualizar incidencias','Registrar una corrección verificada'],
  ms:['Sahkan alat anda','Jejak dan kemas kini isu','Rekod pembaikan yang disahkan'],
  ja:['ツールを認証する','課題を追跡・更新する','検証済みの修正を記録する'],
  ko:['도구 인증','이슈 추적 및 업데이트','검증된 수정 기록'],
  pt:['Autenticar a ferramenta','Acompanhar e atualizar problemas','Registar uma correção verificada'],
  ar:['مصادقة أداتك','تتبّع المشكلات وتحديثها','تسجيل إصلاح تم التحقق منه'],
  hi:['अपने टूल को प्रमाणित करें','समस्याएँ ट्रैक और अपडेट करें','सत्यापित सुधार दर्ज करें']
};
for (const [code, values] of Object.entries(documentationHeadingTranslations)) {
  Object.assign(dictionaries[code], Object.fromEntries(documentationHeadingKeys.map((key,index)=>[key,values[index]])));
}

export const authenticationKeys = [
  'Set up administrator','Recover administrator access','Use your private setup key to create the first administrator.',
  'Use your private setup key to choose a new password for the site owner. Every session of that account is signed out.',
  'Request reporter access. This project’s administrator must approve your account before you can sign in.',
  'Manage users and monitor workspace testing statistics.','Sign in to report issues and update their status.',
  'First-time administrator setup','Forgot the administrator password?','Back to sign in',
  'Cross-origin changes are restricted.','Check your credentials and workspace access.',
  'Your request is awaiting approval from this workspace’s administrator.','Only the site owner can recover the administrator account.',
  'The administrator setup key is incorrect.','Use a password of at least 10 characters.',
  'Use a name without @, a valid email, and a password of at least 10 characters.',
  'The administrator account has already been set up.','This name or email is already in use.',
  'Workspace unavailable. Check your project link.','Too many attempts. Try again in ten minutes.',
  'The server could not complete the request. Please try again.','Request failed.',
  'The request could not be completed. Please try again.',
  'Request received. Your workspace administrator must approve access before you can sign in. If this name or email is already registered here, no new request is created, so ask your administrator.',
  'Password reset. Sign in with the new password.','Workspace connection unavailable. Retry to load this workspace.'
];

const authenticationTranslations = {
  'zh-CN':['设置管理员','恢复管理员访问权限','使用您的私密设置密钥创建首位管理员。','使用您的私密设置密钥为站点所有者设置新密码。该账户的所有会话都会退出。','申请报告人访问权限。此项目的管理员必须批准您的账户，您才能登录。','管理用户并监控工作区测试统计信息。','登录以报告问题并更新其状态。','首次设置管理员','忘记管理员密码？','返回登录','禁止跨来源更改。','请检查您的凭据和工作区访问权限。','您的申请正在等待此工作区管理员批准。','只有站点所有者才能恢复管理员账户。','管理员设置密钥不正确。','请使用至少 10 个字符的密码。','请使用不含 @ 的姓名、有效的电子邮箱以及至少 10 个字符的密码。','管理员账户已设置。','此姓名或电子邮箱已被使用。','工作区不可用。请检查您的项目链接。','尝试次数过多。请在十分钟后重试。','服务器无法完成请求。请重试。','请求失败。','无法完成请求。请重试。','申请已收到。您的工作区管理员必须批准访问权限，您才能登录。如果此姓名或电子邮箱已在此处注册，则不会创建新申请，请联系管理员。','密码已重置。请使用新密码登录。','工作区连接不可用。请重试以加载此工作区。'],
  'zh-TW':['設定管理員','恢復管理員存取權','使用您的私密設定金鑰建立首位管理員。','使用您的私密設定金鑰為網站擁有者設定新密碼。該帳戶的所有工作階段都會登出。','申請回報者存取權。此專案的管理員必須核准您的帳戶，您才能登入。','管理使用者並監控工作區測試統計資料。','登入以回報問題並更新其狀態。','首次設定管理員','忘記管理員密碼？','返回登入','禁止跨來源變更。','請檢查您的憑證與工作區存取權。','您的申請正在等待此工作區管理員核准。','只有網站擁有者可以恢復管理員帳戶。','管理員設定金鑰不正確。','請使用至少 10 個字元的密碼。','請使用不含 @ 的姓名、有效的電子郵件與至少 10 個字元的密碼。','管理員帳戶已設定。','此姓名或電子郵件已被使用。','工作區無法使用。請檢查您的專案連結。','嘗試次數過多。請在十分鐘後重試。','伺服器無法完成要求。請重試。','要求失敗。','無法完成要求。請重試。','已收到申請。您的工作區管理員必須核准存取權，您才能登入。如果此姓名或電子郵件已在此處註冊，就不會建立新申請，請聯絡管理員。','密碼已重設。請使用新密碼登入。','工作區連線無法使用。請重試以載入此工作區。'],
  de:['Administrator einrichten','Administratorzugriff wiederherstellen','Verwenden Sie Ihren privaten Einrichtungsschlüssel, um den ersten Administrator anzulegen.','Verwenden Sie Ihren privaten Einrichtungsschlüssel, um ein neues Passwort für den Website-Eigentümer festzulegen. Alle Sitzungen dieses Kontos werden abgemeldet.','Reporter-Zugriff anfordern. Der Projektadministrator muss Ihr Konto genehmigen, bevor Sie sich anmelden können.','Benutzer verwalten und Teststatistiken des Arbeitsbereichs überwachen.','Melden Sie sich an, um Issues zu melden und ihren Status zu aktualisieren.','Erstmalige Administrator-Einrichtung','Administratorpasswort vergessen?','Zurück zur Anmeldung','Änderungen von einer anderen Herkunft sind eingeschränkt.','Überprüfen Sie Ihre Anmeldedaten und den Arbeitsbereichszugriff.','Ihre Anfrage wartet auf die Genehmigung des Arbeitsbereichadministrators.','Nur der Website-Eigentümer kann das Administratorkonto wiederherstellen.','Der Administrator-Einrichtungsschlüssel ist falsch.','Verwenden Sie ein Passwort mit mindestens 10 Zeichen.','Verwenden Sie einen Namen ohne @, eine gültige E-Mail-Adresse und ein Passwort mit mindestens 10 Zeichen.','Das Administratorkonto wurde bereits eingerichtet.','Dieser Name oder diese E-Mail-Adresse wird bereits verwendet.','Arbeitsbereich nicht verfügbar. Prüfen Sie Ihren Projektlink.','Zu viele Versuche. Versuchen Sie es in zehn Minuten erneut.','Der Server konnte die Anfrage nicht abschließen. Bitte versuchen Sie es erneut.','Anfrage fehlgeschlagen.','Die Anfrage konnte nicht abgeschlossen werden. Bitte versuchen Sie es erneut.','Anfrage erhalten. Ihr Arbeitsbereichadministrator muss den Zugriff genehmigen, bevor Sie sich anmelden können. Ist dieser Name oder diese E-Mail-Adresse bereits registriert, wird keine neue Anfrage erstellt; wenden Sie sich dann an Ihren Administrator.','Passwort zurückgesetzt. Melden Sie sich mit dem neuen Passwort an.','Verbindung zum Arbeitsbereich nicht verfügbar. Versuchen Sie erneut, ihn zu laden.'],
  fr:['Configurer l’administrateur','Récupérer l’accès administrateur','Utilisez votre clé de configuration privée pour créer le premier administrateur.','Utilisez votre clé de configuration privée pour choisir un nouveau mot de passe pour le propriétaire du site. Toutes les sessions de ce compte seront déconnectées.','Demandez un accès rapporteur. L’administrateur du projet doit approuver votre compte avant votre connexion.','Gérez les utilisateurs et surveillez les statistiques de test de l’espace.','Connectez-vous pour signaler des problèmes et mettre à jour leur état.','Première configuration administrateur','Mot de passe administrateur oublié ?','Retour à la connexion','Les modifications inter-origines sont limitées.','Vérifiez vos identifiants et votre accès à l’espace.','Votre demande attend l’approbation de l’administrateur de cet espace.','Seul le propriétaire du site peut récupérer le compte administrateur.','La clé de configuration administrateur est incorrecte.','Utilisez un mot de passe d’au moins 10 caractères.','Utilisez un nom sans @, une adresse e-mail valide et un mot de passe d’au moins 10 caractères.','Le compte administrateur a déjà été configuré.','Ce nom ou cette adresse e-mail est déjà utilisé.','Espace indisponible. Vérifiez le lien de votre projet.','Trop de tentatives. Réessayez dans dix minutes.','Le serveur n’a pas pu terminer la requête. Veuillez réessayer.','Échec de la requête.','La requête n’a pas pu être terminée. Veuillez réessayer.','Demande reçue. L’administrateur de votre espace doit approuver l’accès avant votre connexion. Si ce nom ou cette adresse e-mail est déjà enregistré ici, aucune nouvelle demande n’est créée ; contactez votre administrateur.','Mot de passe réinitialisé. Connectez-vous avec le nouveau mot de passe.','Connexion à l’espace indisponible. Réessayez pour charger cet espace.'],
  es:['Configurar administrador','Recuperar acceso de administrador','Usa tu clave de configuración privada para crear el primer administrador.','Usa tu clave de configuración privada para elegir una nueva contraseña para el propietario del sitio. Se cerrarán todas las sesiones de esa cuenta.','Solicita acceso de informante. El administrador del proyecto debe aprobar tu cuenta antes de que puedas iniciar sesión.','Gestiona usuarios y supervisa las estadísticas de pruebas del espacio.','Inicia sesión para informar incidencias y actualizar su estado.','Configuración inicial del administrador','¿Olvidaste la contraseña del administrador?','Volver al inicio de sesión','Los cambios entre orígenes están restringidos.','Comprueba tus credenciales y el acceso al espacio.','Tu solicitud está pendiente de aprobación por el administrador de este espacio.','Solo el propietario del sitio puede recuperar la cuenta de administrador.','La clave de configuración del administrador es incorrecta.','Usa una contraseña de al menos 10 caracteres.','Usa un nombre sin @, un correo válido y una contraseña de al menos 10 caracteres.','La cuenta de administrador ya está configurada.','Este nombre o correo ya está en uso.','El espacio no está disponible. Comprueba el enlace del proyecto.','Demasiados intentos. Vuelve a intentarlo en diez minutos.','El servidor no pudo completar la solicitud. Inténtalo de nuevo.','La solicitud falló.','No se pudo completar la solicitud. Inténtalo de nuevo.','Solicitud recibida. El administrador de tu espacio debe aprobar el acceso antes de que puedas iniciar sesión. Si este nombre o correo ya está registrado aquí, no se crea otra solicitud; consulta al administrador.','Contraseña restablecida. Inicia sesión con la nueva contraseña.','La conexión al espacio no está disponible. Reintenta para cargarlo.'],
  ms:['Sediakan pentadbir','Pulihkan akses pentadbir','Gunakan kunci persediaan peribadi anda untuk mencipta pentadbir pertama.','Gunakan kunci persediaan peribadi anda untuk memilih kata laluan baharu bagi pemilik laman. Semua sesi akaun itu akan dilog keluar.','Mohon akses pelapor. Pentadbir projek mesti meluluskan akaun anda sebelum anda boleh log masuk.','Urus pengguna dan pantau statistik ujian ruang kerja.','Log masuk untuk melaporkan isu dan mengemas kini statusnya.','Persediaan pentadbir kali pertama','Lupa kata laluan pentadbir?','Kembali untuk log masuk','Perubahan merentas asal disekat.','Semak kelayakan dan akses ruang kerja anda.','Permintaan anda sedang menunggu kelulusan pentadbir ruang kerja ini.','Hanya pemilik laman boleh memulihkan akaun pentadbir.','Kunci persediaan pentadbir tidak betul.','Gunakan kata laluan sekurang-kurangnya 10 aksara.','Gunakan nama tanpa @, e-mel yang sah dan kata laluan sekurang-kurangnya 10 aksara.','Akaun pentadbir telah pun disediakan.','Nama atau e-mel ini sudah digunakan.','Ruang kerja tidak tersedia. Semak pautan projek anda.','Terlalu banyak percubaan. Cuba lagi dalam sepuluh minit.','Pelayan tidak dapat melengkapkan permintaan. Sila cuba lagi.','Permintaan gagal.','Permintaan tidak dapat diselesaikan. Sila cuba lagi.','Permintaan diterima. Pentadbir ruang kerja anda mesti meluluskan akses sebelum anda boleh log masuk. Jika nama atau e-mel ini sudah didaftarkan di sini, tiada permintaan baharu dibuat; hubungi pentadbir anda.','Kata laluan ditetapkan semula. Log masuk dengan kata laluan baharu.','Sambungan ruang kerja tidak tersedia. Cuba lagi untuk memuatkan ruang kerja ini.'],
  ja:['管理者を設定','管理者アクセスを復旧','非公開のセットアップキーを使用して最初の管理者を作成します。','非公開のセットアップキーを使用してサイト所有者の新しいパスワードを設定します。このアカウントのすべてのセッションがサインアウトされます。','報告者アクセスを申請します。サインインする前にプロジェクト管理者によるアカウントの承認が必要です。','ユーザーを管理し、ワークスペースのテスト統計を監視します。','サインインして課題を報告し、ステータスを更新します。','初回の管理者設定','管理者パスワードを忘れた場合','サインインに戻る','オリジンをまたぐ変更は制限されています。','認証情報とワークスペースへのアクセス権を確認してください。','申請はこのワークスペースの管理者による承認待ちです。','管理者アカウントを復旧できるのはサイト所有者だけです。','管理者セットアップキーが正しくありません。','10文字以上のパスワードを使用してください。','@ を含まない名前、有効なメールアドレス、10文字以上のパスワードを使用してください。','管理者アカウントはすでに設定されています。','この名前またはメールアドレスはすでに使用されています。','ワークスペースを利用できません。プロジェクトリンクを確認してください。','試行回数が多すぎます。10分後にもう一度お試しください。','サーバーはリクエストを完了できませんでした。もう一度お試しください。','リクエストに失敗しました。','リクエストを完了できませんでした。もう一度お試しください。','申請を受け付けました。サインインする前にワークスペース管理者によるアクセスの承認が必要です。この名前またはメールアドレスがすでに登録されている場合、新しい申請は作成されないため、管理者にお問い合わせください。','パスワードをリセットしました。新しいパスワードでサインインしてください。','ワークスペースに接続できません。再試行して読み込んでください。'],
  ko:['관리자 설정','관리자 액세스 복구','비공개 설정 키를 사용해 첫 관리자를 만드세요.','비공개 설정 키를 사용해 사이트 소유자의 새 비밀번호를 설정하세요. 이 계정의 모든 세션이 로그아웃됩니다.','보고자 액세스를 요청하세요. 로그인하기 전에 프로젝트 관리자가 계정을 승인해야 합니다.','사용자를 관리하고 작업 공간 테스트 통계를 모니터링하세요.','로그인하여 이슈를 보고하고 상태를 업데이트하세요.','최초 관리자 설정','관리자 비밀번호를 잊으셨나요?','로그인으로 돌아가기','교차 출처 변경은 제한됩니다.','자격 증명과 작업 공간 액세스를 확인하세요.','요청이 이 작업 공간 관리자의 승인을 기다리고 있습니다.','사이트 소유자만 관리자 계정을 복구할 수 있습니다.','관리자 설정 키가 올바르지 않습니다.','10자 이상의 비밀번호를 사용하세요.','@가 없는 이름, 올바른 이메일, 10자 이상의 비밀번호를 사용하세요.','관리자 계정이 이미 설정되었습니다.','이 이름 또는 이메일은 이미 사용 중입니다.','작업 공간을 사용할 수 없습니다. 프로젝트 링크를 확인하세요.','시도 횟수가 너무 많습니다. 10분 후 다시 시도하세요.','서버에서 요청을 완료할 수 없습니다. 다시 시도하세요.','요청에 실패했습니다.','요청을 완료할 수 없습니다. 다시 시도하세요.','요청이 접수되었습니다. 로그인하려면 작업 공간 관리자가 액세스를 승인해야 합니다. 이 이름이나 이메일이 이미 등록되어 있으면 새 요청이 생성되지 않으므로 관리자에게 문의하세요.','비밀번호가 재설정되었습니다. 새 비밀번호로 로그인하세요.','작업 공간에 연결할 수 없습니다. 다시 시도하여 불러오세요.'],
  pt:['Configurar administrador','Recuperar acesso de administrador','Use a sua chave de configuração privada para criar o primeiro administrador.','Use a sua chave de configuração privada para escolher uma nova palavra-passe para o proprietário do site. Todas as sessões dessa conta serão terminadas.','Peça acesso de repórter. O administrador do projeto deve aprovar a sua conta antes de iniciar sessão.','Faça a gestão dos utilizadores e acompanhe as estatísticas de teste do espaço.','Inicie sessão para reportar problemas e atualizar o respetivo estado.','Configuração inicial do administrador','Esqueceu-se da palavra-passe do administrador?','Voltar ao início de sessão','As alterações entre origens estão restringidas.','Verifique as credenciais e o acesso ao espaço.','O seu pedido aguarda a aprovação do administrador deste espaço.','Só o proprietário do site pode recuperar a conta de administrador.','A chave de configuração do administrador está incorreta.','Use uma palavra-passe com pelo menos 10 caracteres.','Use um nome sem @, um e-mail válido e uma palavra-passe com pelo menos 10 caracteres.','A conta de administrador já foi configurada.','Este nome ou e-mail já está a ser utilizado.','Espaço indisponível. Verifique a ligação do projeto.','Demasiadas tentativas. Tente novamente dentro de dez minutos.','O servidor não conseguiu concluir o pedido. Tente novamente.','O pedido falhou.','Não foi possível concluir o pedido. Tente novamente.','Pedido recebido. O administrador do espaço deve aprovar o acesso antes de iniciar sessão. Se este nome ou e-mail já estiver registado aqui, não será criado outro pedido; contacte o administrador.','Palavra-passe redefinida. Inicie sessão com a nova palavra-passe.','A ligação ao espaço não está disponível. Tente novamente para o carregar.'],
  ar:['إعداد المسؤول','استعادة وصول المسؤول','استخدم مفتاح الإعداد الخاص لإنشاء المسؤول الأول.','استخدم مفتاح الإعداد الخاص لاختيار كلمة مرور جديدة لمالك الموقع. سيتم تسجيل خروج جميع جلسات ذلك الحساب.','اطلب وصول المبلّغ. يجب أن يوافق مسؤول المشروع على حسابك قبل تسجيل الدخول.','أدِر المستخدمين وراقب إحصاءات اختبار مساحة العمل.','سجّل الدخول للإبلاغ عن المشكلات وتحديث حالتها.','إعداد المسؤول لأول مرة','هل نسيت كلمة مرور المسؤول؟','العودة إلى تسجيل الدخول','التغييرات عبر المصادر مقيّدة.','تحقق من بيانات الاعتماد والوصول إلى مساحة العمل.','طلبك في انتظار موافقة مسؤول مساحة العمل هذه.','يمكن لمالك الموقع فقط استعادة حساب المسؤول.','مفتاح إعداد المسؤول غير صحيح.','استخدم كلمة مرور لا تقل عن 10 أحرف.','استخدم اسمًا بدون @ وبريدًا إلكترونيًا صالحًا وكلمة مرور لا تقل عن 10 أحرف.','تم إعداد حساب المسؤول بالفعل.','هذا الاسم أو البريد الإلكتروني مستخدم بالفعل.','مساحة العمل غير متاحة. تحقق من رابط المشروع.','محاولات كثيرة جدًا. حاول مرة أخرى بعد عشر دقائق.','تعذر على الخادم إكمال الطلب. حاول مرة أخرى.','فشل الطلب.','تعذر إكمال الطلب. حاول مرة أخرى.','تم استلام الطلب. يجب أن يوافق مسؤول مساحة العمل على الوصول قبل تسجيل الدخول. إذا كان هذا الاسم أو البريد مسجلًا بالفعل فلن يُنشأ طلب جديد؛ تواصل مع المسؤول.','تمت إعادة تعيين كلمة المرور. سجّل الدخول بكلمة المرور الجديدة.','اتصال مساحة العمل غير متاح. أعد المحاولة لتحميل مساحة العمل.'],
  hi:['व्यवस्थापक सेट अप करें','व्यवस्थापक पहुँच पुनः प्राप्त करें','पहला व्यवस्थापक बनाने के लिए अपनी निजी सेटअप कुंजी का उपयोग करें।','साइट स्वामी के लिए नया पासवर्ड चुनने हेतु अपनी निजी सेटअप कुंजी का उपयोग करें। उस खाते के सभी सत्र साइन आउट हो जाएँगे।','रिपोर्टर पहुँच का अनुरोध करें। साइन इन करने से पहले प्रोजेक्ट व्यवस्थापक को आपका खाता स्वीकृत करना होगा।','उपयोगकर्ताओं को प्रबंधित करें और कार्यस्थान परीक्षण आँकड़ों की निगरानी करें।','समस्याएँ रिपोर्ट करने और उनकी स्थिति अपडेट करने के लिए साइन इन करें।','पहली बार व्यवस्थापक सेटअप','व्यवस्थापक पासवर्ड भूल गए?','साइन इन पर वापस जाएँ','क्रॉस-ओरिजिन बदलाव प्रतिबंधित हैं।','अपने क्रेडेंशियल और कार्यस्थान पहुँच की जाँच करें।','आपका अनुरोध इस कार्यस्थान के व्यवस्थापक की स्वीकृति की प्रतीक्षा में है।','केवल साइट स्वामी व्यवस्थापक खाता पुनः प्राप्त कर सकता है।','व्यवस्थापक सेटअप कुंजी गलत है।','कम से कम 10 वर्ण का पासवर्ड उपयोग करें।','@ के बिना नाम, मान्य ईमेल और कम से कम 10 वर्ण का पासवर्ड उपयोग करें।','व्यवस्थापक खाता पहले ही सेट अप हो चुका है।','यह नाम या ईमेल पहले से उपयोग में है।','कार्यस्थान उपलब्ध नहीं है। अपना प्रोजेक्ट लिंक जाँचें।','बहुत अधिक प्रयास। दस मिनट बाद फिर कोशिश करें।','सर्वर अनुरोध पूरा नहीं कर सका। फिर कोशिश करें।','अनुरोध विफल हुआ।','अनुरोध पूरा नहीं किया जा सका। फिर कोशिश करें।','अनुरोध प्राप्त हुआ। साइन इन करने से पहले आपके कार्यस्थान व्यवस्थापक को पहुँच स्वीकृत करनी होगी। यदि यह नाम या ईमेल पहले से पंजीकृत है, तो नया अनुरोध नहीं बनेगा; अपने व्यवस्थापक से संपर्क करें।','पासवर्ड रीसेट हो गया। नए पासवर्ड से साइन इन करें।','कार्यस्थान कनेक्शन उपलब्ध नहीं है। इसे लोड करने के लिए फिर कोशिश करें।']
};

for (const [code, values] of Object.entries(authenticationTranslations)) {
  if (values.length !== authenticationKeys.length) throw Error('Incomplete authentication translations for '+code);
  Object.assign(dictionaries[code], Object.fromEntries(authenticationKeys.map((key,index)=>[key,values[index]])));
}

export const systemWorkspaceKeys = ['UAT workspace','UAT workspace overview','Workspace ‘{code}’ was not found','Back to home'];
const systemWorkspaceTranslations = {
  'zh-CN':['UAT 测试工作区','UAT 测试工作区概览','找不到工作区“{code}”','返回首页'],
  'zh-TW':['UAT 測試工作區','UAT 測試工作區總覽','找不到工作區「{code}」','返回首頁'],
  de:['UAT-Test-Arbeitsbereich','Übersicht des UAT-Test-Arbeitsbereichs','Arbeitsbereich „{code}“ wurde nicht gefunden','Zur Startseite'],
  fr:['Espace de test UAT','Vue d’ensemble de l’espace de test UAT','L’espace de travail « {code} » est introuvable','Retour à l’accueil'],
  es:['Espacio de trabajo UAT','Resumen del espacio de trabajo UAT','No se encontró el espacio de trabajo «{code}»','Volver al inicio'],
  ms:['Ruang kerja UAT','Gambaran keseluruhan ruang kerja UAT','Ruang kerja “{code}” tidak ditemui','Kembali ke laman utama'],
  ja:['UATワークスペース','UATワークスペースの概要','ワークスペース「{code}」が見つかりません','ホームに戻る'],
  ko:['UAT 작업 공간','UAT 작업 공간 개요','작업 공간 ‘{code}’을(를) 찾을 수 없습니다','홈으로 돌아가기'],
  pt:['Espaço de trabalho UAT','Visão geral do espaço de trabalho UAT','O espaço de trabalho “{code}” não foi encontrado','Voltar ao início'],
  ar:['مساحة عمل UAT','نظرة عامة على مساحة عمل UAT','تعذر العثور على مساحة العمل «{code}»','العودة إلى الصفحة الرئيسية'],
  hi:['UAT परीक्षण कार्यस्थान','UAT परीक्षण कार्यस्थान का अवलोकन','कार्यस्थान ‘{code}’ नहीं मिला','मुखपृष्ठ पर वापस जाएँ']
};
for (const [code, values] of Object.entries(systemWorkspaceTranslations)) {
  Object.assign(dictionaries[code], Object.fromEntries(systemWorkspaceKeys.map((key,index)=>[key,values[index]])));
}

export const siteManagementKeys = [
  'Manage workspace access, attachment storage and upload limits.','Reporter sign-in','Admin sign-in',
  'Workspace settings','Clean up files','Manage project-admins','Manage members','Back to Site management'
];
const siteManagementTranslations = {
  'zh-CN':['管理工作区访问权限、附件存储和上传限制。','报告人登录','管理员登录','工作区设置','清理文件','管理项目管理员','管理成员','返回站点管理'],
  'zh-TW':['管理工作區存取權、附件儲存與上傳限制。','回報者登入','管理員登入','工作區設定','清理檔案','管理專案管理員','管理成員','返回網站管理'],
  de:['Arbeitsbereichszugriff, Anhangspeicher und Upload-Limits verwalten.','Reporter-Anmeldung','Administrator-Anmeldung','Arbeitsbereichseinstellungen','Dateien bereinigen','Projektadministratoren verwalten','Mitglieder verwalten','Zurück zur Websiteverwaltung'],
  fr:['Gérez l’accès aux espaces, le stockage des pièces jointes et les limites d’envoi.','Connexion rapporteur','Connexion administrateur','Paramètres de l’espace','Nettoyer les fichiers','Gérer les administrateurs du projet','Gérer les membres','Retour à la gestion du site'],
  es:['Gestiona el acceso a los espacios, el almacenamiento de adjuntos y los límites de carga.','Acceso de informante','Acceso de administrador','Configuración del espacio','Limpiar archivos','Gestionar administradores del proyecto','Gestionar miembros','Volver a la gestión del sitio'],
  ms:['Urus akses ruang kerja, storan lampiran dan had muat naik.','Log masuk pelapor','Log masuk pentadbir','Tetapan ruang kerja','Bersihkan fail','Urus pentadbir projek','Urus ahli','Kembali ke pengurusan tapak'],
  ja:['ワークスペースへのアクセス、添付ファイルの保存容量、アップロード上限を管理します。','報告者サインイン','管理者サインイン','ワークスペース設定','ファイルを整理','プロジェクト管理者を管理','メンバーを管理','サイト管理に戻る'],
  ko:['작업 공간 액세스, 첨부 파일 저장 공간 및 업로드 제한을 관리합니다.','보고자 로그인','관리자 로그인','작업 공간 설정','파일 정리','프로젝트 관리자 관리','구성원 관리','사이트 관리로 돌아가기'],
  pt:['Faça a gestão do acesso aos espaços, armazenamento de anexos e limites de envio.','Início de sessão do repórter','Início de sessão do administrador','Definições do espaço','Limpar ficheiros','Gerir administradores do projeto','Gerir membros','Voltar à gestão do site'],
  ar:['أدِر الوصول إلى مساحات العمل وتخزين المرفقات وحدود التحميل.','دخول المبلّغ','دخول المسؤول','إعدادات مساحة العمل','تنظيف الملفات','إدارة مسؤولي المشروع','إدارة الأعضاء','العودة إلى إدارة الموقع'],
  hi:['कार्यस्थान पहुँच, अटैचमेंट संग्रहण और अपलोड सीमाएँ प्रबंधित करें।','रिपोर्टर साइन इन','व्यवस्थापक साइन इन','कार्यस्थान सेटिंग','फ़ाइलें साफ़ करें','प्रोजेक्ट व्यवस्थापकों को प्रबंधित करें','सदस्य प्रबंधित करें','साइट प्रबंधन पर वापस जाएँ']
};
for (const [code, values] of Object.entries(siteManagementTranslations)) {
  Object.assign(dictionaries[code], Object.fromEntries(siteManagementKeys.map((key,index)=>[key,values[index]])));
}

export const managementAndStorageKeys = [
  'Approve access and manage reporters for {workspace}.','Reporter sign-in link','Export statistics','Invite reporters','Add user',
  '{count} of {limit} project administrator slots used.','Role','Access','Actions','project-admin','Site owner','Active','Blocked',
  'Pending approval','Approve','Reject','Block','Unblock','Usage could not be loaded.',
  'Workspace attachment sizes and estimated database usage as of {date}.','Database','Estimated workspace row data',
  'Screenshots and images','Videos','Other files','{count} file','{count} files',
  'Current Sites hosting charge: US$0 through December 31, 2026.',
  'Forecast at the proposed January 2027 Sites rates, holding today’s storage constant for a full month. Enter expected traffic and the credits available to this site after other sites use their share.',
  '{total} credits/month','{storage} for storage and base fee','{overage} above allowance','US${dollars} estimated overage',
  '25 base credits + 150 per GiB-month of database space + 3.75 per GiB-month of files + 16 per 100,000 requests. The database estimate excludes shared indexes and database overhead. The base fee is shared across projects and should be counted once for the entire site. The shared monthly allowances are 125 credits for Plus, 375 for Pro and 125 per Business seat. Enterprise terms vary. This forecast excludes subscription fees, taxes, custom domains and Vercel charges.',
  'OpenAI Sites pricing','Enter nonnegative values for requests and available credits.',
  'The database measurement is unavailable. Refresh usage to calculate a forecast.',
  'Changing your password signs out all browsers and API clients for this workspace account.',
  'Set a new password for {name} ({email}) in {workspace}.','Resetting the password signs this account out of all browsers and API clients.','Unavailable',
  'All issues in this project as of download time, grouped by current status and priority.','Download Excel',
  'Formatted summary and a worksheet of issue counts.','Download CSV','One row per status and priority, ready to combine across projects.'
];
const managementAndStorageTranslations = {
  'zh-CN':['批准并管理 {workspace} 的报告人。','报告人登录链接','导出统计数据','邀请报告人','添加用户','已使用 {count}/{limit} 个项目管理员名额。','角色','访问权限','操作','项目管理员','站点所有者','已启用','已阻止','待批准','批准','拒绝','阻止','解除阻止','无法加载用量。','截至 {date} 的工作区附件大小和估计数据库用量。','数据库','估计的工作区行数据','截图和图片','视频','其他文件','{count} 个文件','{count} 个文件','当前 Sites 托管费用：截至 2026 年 12 月 31 日为 US$0。','按拟议的 2027 年 1 月 Sites 费率预测，并假设当前存储量整月保持不变。请输入预期流量以及其他站点使用其份额后此站点可用的额度。','每月 {total} 个额度','存储和基础费用 {storage}','超出额度 {overage}','预计超额费用 US${dollars}','25 个基础额度 + 每 GiB 月数据库空间 150 个额度 + 每 GiB 月文件 3.75 个额度 + 每 100,000 次请求 16 个额度。数据库估算不包括共享索引和数据库开销。基础费用由所有项目共享，整个站点只应计算一次。共享月度额度为 Plus 125 个、Pro 375 个、Business 每席位 125 个。Enterprise 条款可能不同。此预测不包括订阅费、税费、自定义域名和 Vercel 费用。','OpenAI Sites 定价','请输入非负的请求数和可用额度。','数据库测量不可用。请刷新用量以计算预测。','更改密码会让此工作区账户在所有浏览器和 API 客户端中退出。','在 {workspace} 中为 {name}（{email}）设置新密码。','重置密码会让此账户在所有浏览器和 API 客户端中退出。','不可用','下载时此项目中的所有问题，按当前状态和优先级分组。','下载 Excel','格式化摘要和问题数量工作表。','下载 CSV','每种状态和优先级一行，可用于跨项目合并。'],
  'zh-TW':['核准並管理 {workspace} 的回報者。','回報者登入連結','匯出統計資料','邀請回報者','新增使用者','已使用 {count}/{limit} 個專案管理員名額。','角色','存取權','操作','專案管理員','網站擁有者','啟用中','已封鎖','等待核准','核准','拒絕','封鎖','解除封鎖','無法載入用量。','截至 {date} 的工作區附件大小與估計資料庫用量。','資料庫','估計的工作區資料列資料','螢幕截圖與圖片','影片','其他檔案','{count} 個檔案','{count} 個檔案','目前的 Sites 代管費用：截至 2026 年 12 月 31 日為 US$0。','依擬議的 2027 年 1 月 Sites 費率預測，並假設目前儲存量整月保持不變。請輸入預期流量，以及其他網站使用其份額後此網站可用的額度。','每月 {total} 個額度','儲存與基本費用 {storage}','超出額度 {overage}','預估超額費用 US${dollars}','25 個基本額度 + 每 GiB 月資料庫空間 150 個額度 + 每 GiB 月檔案 3.75 個額度 + 每 100,000 次要求 16 個額度。資料庫估算不含共用索引與資料庫額外負擔。基本費用由各專案共用，整個網站只應計算一次。共用每月額度為 Plus 125 個、Pro 375 個、Business 每席位 125 個。Enterprise 條款可能不同。此預測不含訂閱費、稅金、自訂網域與 Vercel 費用。','OpenAI Sites 定價','請輸入非負的要求數與可用額度。','資料庫測量無法使用。請重新整理用量以計算預測。','變更密碼會讓此工作區帳戶在所有瀏覽器與 API 用戶端中登出。','在 {workspace} 中為 {name}（{email}）設定新密碼。','重設密碼會讓此帳戶在所有瀏覽器與 API 用戶端中登出。','無法使用','下載時此專案中的所有問題，依目前狀態與優先順序分組。','下載 Excel','格式化摘要與問題數量工作表。','下載 CSV','每種狀態與優先順序一列，可用於跨專案合併。'],
  de:['Zugriff genehmigen und Reporter für {workspace} verwalten.','Reporter-Anmeldelink','Statistiken exportieren','Reporter einladen','Benutzer hinzufügen','{count} von {limit} Projektadministrator-Plätzen belegt.','Rolle','Zugriff','Aktionen','Projektadministrator','Website-Eigentümer','Aktiv','Gesperrt','Genehmigung ausstehend','Genehmigen','Ablehnen','Sperren','Entsperren','Nutzung konnte nicht geladen werden.','Größe der Arbeitsbereichsanhänge und geschätzte Datenbanknutzung am {date}.','Datenbank','Geschätzte Arbeitsbereichs-Zeilendaten','Screenshots und Bilder','Videos','Andere Dateien','{count} Datei','{count} Dateien','Aktuelle Sites-Hostingkosten: 0 US$ bis 31. Dezember 2026.','Prognose zu den vorgeschlagenen Sites-Preisen ab Januar 2027 bei gleichbleibendem Speicher für einen vollen Monat. Geben Sie den erwarteten Datenverkehr und die Credits ein, die dieser Website verbleiben, nachdem andere Websites ihren Anteil genutzt haben.','{total} Credits/Monat','{storage} für Speicher und Grundgebühr','{overage} über dem Kontingent','Geschätzte Mehrkosten: {dollars} US$','25 Basis-Credits + 150 pro GiB-Monat Datenbankspeicher + 3,75 pro GiB-Monat Dateien + 16 pro 100.000 Anfragen. Die Datenbankschätzung schließt gemeinsame Indizes und Datenbank-Overhead aus. Die Grundgebühr wird projektübergreifend geteilt und sollte für die gesamte Website nur einmal gezählt werden. Die gemeinsamen Monatskontingente betragen 125 Credits für Plus, 375 für Pro und 125 pro Business-Platz. Enterprise-Bedingungen können abweichen. Diese Prognose schließt Abonnementgebühren, Steuern, benutzerdefinierte Domains und Vercel-Kosten aus.','OpenAI Sites-Preise','Geben Sie nicht negative Werte für Anfragen und verfügbare Credits ein.','Die Datenbankmessung ist nicht verfügbar. Aktualisieren Sie die Nutzung, um eine Prognose zu berechnen.','Beim Ändern des Passworts wird dieses Arbeitsbereichskonto in allen Browsern und API-Clients abgemeldet.','Neues Passwort für {name} ({email}) in {workspace} festlegen.','Beim Zurücksetzen des Passworts wird dieses Konto in allen Browsern und API-Clients abgemeldet.','Nicht verfügbar','Alle Issues dieses Projekts zum Downloadzeitpunkt, gruppiert nach aktuellem Status und Priorität.','Excel herunterladen','Formatierte Zusammenfassung und Arbeitsblatt mit Issue-Anzahlen.','CSV herunterladen','Eine Zeile pro Status und Priorität, bereit zum Zusammenführen über Projekte hinweg.'],
  fr:['Approuvez les accès et gérez les rapporteurs de {workspace}.','Lien de connexion du rapporteur','Exporter les statistiques','Inviter des rapporteurs','Ajouter un utilisateur','{count} emplacements d’administrateur de projet utilisés sur {limit}.','Rôle','Accès','Actions','administrateur de projet','Propriétaire du site','Actif','Bloqué','Approbation en attente','Approuver','Rejeter','Bloquer','Débloquer','Impossible de charger l’utilisation.','Tailles des pièces jointes de l’espace et utilisation estimée de la base de données au {date}.','Base de données','Données estimées des lignes de l’espace','Captures d’écran et images','Vidéos','Autres fichiers','{count} fichier','{count} fichiers','Frais d’hébergement Sites actuels : 0 $US jusqu’au 31 décembre 2026.','Prévision selon les tarifs Sites proposés pour janvier 2027, en conservant le stockage actuel pendant un mois complet. Saisissez le trafic prévu et les crédits restant disponibles pour ce site après l’utilisation de leur part par les autres sites.','{total} crédits/mois','{storage} pour le stockage et les frais de base','{overage} au-dessus du quota','Dépassement estimé : {dollars} $US','25 crédits de base + 150 par Gio-mois d’espace de base de données + 3,75 par Gio-mois de fichiers + 16 par 100 000 requêtes. L’estimation de la base de données exclut les index partagés et les frais généraux de la base. Les frais de base sont partagés entre les projets et ne doivent être comptés qu’une fois pour l’ensemble du site. Les quotas mensuels partagés sont de 125 crédits pour Plus, 375 pour Pro et 125 par siège Business. Les conditions Enterprise varient. Cette prévision exclut les abonnements, taxes, domaines personnalisés et frais Vercel.','Tarifs OpenAI Sites','Saisissez des valeurs positives ou nulles pour les requêtes et les crédits disponibles.','La mesure de la base de données est indisponible. Actualisez l’utilisation pour calculer une prévision.','La modification du mot de passe déconnecte ce compte de tous les navigateurs et clients API.','Définissez un nouveau mot de passe pour {name} ({email}) dans {workspace}.','La réinitialisation du mot de passe déconnecte ce compte de tous les navigateurs et clients API.','Indisponible','Tous les problèmes de ce projet au moment du téléchargement, regroupés par état actuel et priorité.','Télécharger Excel','Résumé mis en forme et feuille de calcul des nombres de problèmes.','Télécharger le CSV','Une ligne par état et priorité, prête à être combinée entre projets.'],
  es:['Aprueba el acceso y gestiona los informantes de {workspace}.','Enlace de acceso de informante','Exportar estadísticas','Invitar informantes','Añadir usuario','{count} de {limit} plazas de administrador del proyecto utilizadas.','Rol','Acceso','Acciones','administrador del proyecto','Propietario del sitio','Activo','Bloqueado','Aprobación pendiente','Aprobar','Rechazar','Bloquear','Desbloquear','No se pudo cargar el uso.','Tamaños de adjuntos del espacio y uso estimado de la base de datos a fecha de {date}.','Base de datos','Datos estimados de filas del espacio','Capturas de pantalla e imágenes','Vídeos','Otros archivos','{count} archivo','{count} archivos','Cargo actual de alojamiento de Sites: 0 US$ hasta el 31 de diciembre de 2026.','Previsión con las tarifas de Sites propuestas para enero de 2027, manteniendo constante el almacenamiento actual durante un mes completo. Introduce el tráfico esperado y los créditos disponibles para este sitio después de que otros sitios usen su parte.','{total} créditos/mes','{storage} para almacenamiento y tarifa base','{overage} por encima del límite','Exceso estimado: {dollars} US$','25 créditos base + 150 por GiB-mes de espacio de base de datos + 3,75 por GiB-mes de archivos + 16 por cada 100.000 solicitudes. La estimación de la base de datos excluye índices compartidos y sobrecarga. La tarifa base se comparte entre proyectos y debe contarse una sola vez para todo el sitio. Las asignaciones mensuales compartidas son 125 créditos para Plus, 375 para Pro y 125 por plaza Business. Las condiciones Enterprise varían. Esta previsión excluye suscripciones, impuestos, dominios personalizados y cargos de Vercel.','Precios de OpenAI Sites','Introduce valores no negativos para las solicitudes y los créditos disponibles.','La medición de la base de datos no está disponible. Actualiza el uso para calcular una previsión.','Cambiar la contraseña cierra la sesión de esta cuenta en todos los navegadores y clientes API.','Define una contraseña nueva para {name} ({email}) en {workspace}.','Restablecer la contraseña cierra la sesión de esta cuenta en todos los navegadores y clientes API.','No disponible','Todas las incidencias de este proyecto al descargar, agrupadas por estado actual y prioridad.','Descargar Excel','Resumen con formato y hoja de cálculo con el recuento de incidencias.','Descargar CSV','Una fila por estado y prioridad, lista para combinar entre proyectos.'],
  ms:['Luluskan akses dan urus pelapor untuk {workspace}.','Pautan log masuk pelapor','Eksport statistik','Jemput pelapor','Tambah pengguna','{count} daripada {limit} slot pentadbir projek digunakan.','Peranan','Akses','Tindakan','pentadbir projek','Pemilik laman','Aktif','Disekat','Menunggu kelulusan','Luluskan','Tolak','Sekat','Nyahsekat','Penggunaan tidak dapat dimuatkan.','Saiz lampiran ruang kerja dan anggaran penggunaan pangkalan data setakat {date}.','Pangkalan data','Anggaran data baris ruang kerja','Tangkapan skrin dan imej','Video','Fail lain','{count} fail','{count} fail','Caj pengehosan Sites semasa: US$0 hingga 31 Disember 2026.','Ramalan pada kadar Sites Januari 2027 yang dicadangkan dengan storan hari ini dikekalkan untuk sebulan penuh. Masukkan trafik dijangka dan kredit yang tersedia kepada laman ini selepas laman lain menggunakan bahagian mereka.','{total} kredit/bulan','{storage} untuk storan dan yuran asas','{overage} melebihi elaun','Lebihan anggaran US${dollars}','25 kredit asas + 150 bagi setiap GiB-bulan ruang pangkalan data + 3.75 bagi setiap GiB-bulan fail + 16 bagi setiap 100,000 permintaan. Anggaran pangkalan data tidak termasuk indeks dikongsi dan overhed pangkalan data. Yuran asas dikongsi antara projek dan hanya perlu dikira sekali untuk seluruh laman. Elaun bulanan dikongsi ialah 125 kredit untuk Plus, 375 untuk Pro dan 125 bagi setiap tempat Business. Terma Enterprise berbeza. Ramalan ini tidak termasuk yuran langganan, cukai, domain tersuai dan caj Vercel.','Harga OpenAI Sites','Masukkan nilai bukan negatif untuk permintaan dan kredit tersedia.','Pengukuran pangkalan data tidak tersedia. Muat semula penggunaan untuk mengira ramalan.','Menukar kata laluan akan melog keluar akaun ruang kerja ini daripada semua pelayar dan klien API.','Tetapkan kata laluan baharu untuk {name} ({email}) dalam {workspace}.','Menetapkan semula kata laluan akan melog keluar akaun ini daripada semua pelayar dan klien API.','Tidak tersedia'],
  ja:['{workspace} のアクセスを承認し、報告者を管理します。','報告者サインインリンク','統計をエクスポート','報告者を招待','ユーザーを追加','プロジェクト管理者枠 {limit} 件中 {count} 件を使用しています。','ロール','アクセス','操作','プロジェクト管理者','サイト所有者','有効','ブロック済み','承認待ち','承認','拒否','ブロック','ブロック解除','使用量を読み込めませんでした。','{date} 時点のワークスペース添付ファイルサイズと推定データベース使用量。','データベース','推定ワークスペース行データ','スクリーンショットと画像','動画','その他のファイル','{count} ファイル','{count} ファイル','現在の Sites ホスティング料金：2026年12月31日まで US$0。','2027年1月に予定されている Sites 料金に基づき、現在のストレージ量を1か月間維持した場合の予測です。予想トラフィックと、他のサイトが割り当て分を使用した後にこのサイトで利用できるクレジットを入力してください。','月 {total} クレジット','ストレージと基本料金に {storage}','割り当て超過 {overage}','推定超過料金 US${dollars}','基本25クレジット + データベース容量 1 GiB 月あたり150 + ファイル 1 GiB 月あたり3.75 + 100,000リクエストあたり16。データベース見積もりには共有インデックスとデータベースのオーバーヘッドは含まれません。基本料金はプロジェクト間で共有され、サイト全体で一度だけ計上します。共有月間割り当ては Plus が125クレジット、Pro が375、Business は1席あたり125です。Enterprise の条件は異なる場合があります。この予測にはサブスクリプション料金、税、カスタムドメイン、Vercel 料金は含まれません。','OpenAI Sites の料金','リクエスト数と利用可能クレジットには0以上の値を入力してください。','データベース測定値を利用できません。使用量を更新して予測を計算してください。','パスワードを変更すると、このワークスペースアカウントはすべてのブラウザと API クライアントからサインアウトされます。','{workspace} の {name}（{email}）に新しいパスワードを設定します。','パスワードをリセットすると、このアカウントはすべてのブラウザと API クライアントからサインアウトされます。','利用不可'],
  ko:['{workspace}의 액세스를 승인하고 보고자를 관리합니다.','보고자 로그인 링크','통계 내보내기','보고자 초대','사용자 추가','프로젝트 관리자 자리 {limit}개 중 {count}개를 사용 중입니다.','역할','액세스','작업','프로젝트 관리자','사이트 소유자','활성','차단됨','승인 대기 중','승인','거부','차단','차단 해제','사용량을 불러올 수 없습니다.','{date} 기준 작업 공간 첨부 파일 크기와 예상 데이터베이스 사용량입니다.','데이터베이스','예상 작업 공간 행 데이터','스크린샷 및 이미지','동영상','기타 파일','파일 {count}개','파일 {count}개','현재 Sites 호스팅 요금: 2026년 12월 31일까지 US$0.','2027년 1월 제안 Sites 요금을 기준으로 현재 저장 공간을 한 달 동안 유지할 때의 예상치입니다. 예상 트래픽과 다른 사이트가 할당량을 사용한 후 이 사이트에서 사용할 수 있는 크레딧을 입력하세요.','월 {total} 크레딧','저장 공간 및 기본 요금 {storage}','할당량 초과 {overage}','예상 초과 요금 US${dollars}','기본 25 크레딧 + 데이터베이스 공간 GiB-월당 150 + 파일 GiB-월당 3.75 + 요청 100,000건당 16입니다. 데이터베이스 예상치에는 공유 인덱스와 데이터베이스 오버헤드가 포함되지 않습니다. 기본 요금은 프로젝트 간에 공유되며 전체 사이트에서 한 번만 계산해야 합니다. 공유 월간 할당량은 Plus 125 크레딧, Pro 375, Business 좌석당 125입니다. Enterprise 조건은 다를 수 있습니다. 이 예상에는 구독료, 세금, 사용자 지정 도메인 및 Vercel 요금이 포함되지 않습니다.','OpenAI Sites 요금','요청 수와 사용 가능한 크레딧에 0 이상의 값을 입력하세요.','데이터베이스 측정값을 사용할 수 없습니다. 사용량을 새로고침하여 예상치를 계산하세요.','비밀번호를 변경하면 이 작업 공간 계정이 모든 브라우저와 API 클라이언트에서 로그아웃됩니다.','{workspace}에서 {name}({email})의 새 비밀번호를 설정합니다.','비밀번호를 재설정하면 이 계정이 모든 브라우저와 API 클라이언트에서 로그아웃됩니다.','사용할 수 없음'],
  pt:['Aprove o acesso e faça a gestão dos repórteres de {workspace}.','Ligação de início de sessão do repórter','Exportar estatísticas','Convidar repórteres','Adicionar utilizador','{count} de {limit} lugares de administrador do projeto utilizados.','Função','Acesso','Ações','administrador do projeto','Proprietário do site','Ativo','Bloqueado','Aprovação pendente','Aprovar','Rejeitar','Bloquear','Desbloquear','Não foi possível carregar a utilização.','Tamanhos dos anexos do espaço e utilização estimada da base de dados em {date}.','Base de dados','Dados estimados das linhas do espaço','Capturas de ecrã e imagens','Vídeos','Outros ficheiros','{count} ficheiro','{count} ficheiros','Custo atual de alojamento Sites: US$0 até 31 de dezembro de 2026.','Previsão com as tarifas Sites propostas para janeiro de 2027, mantendo o armazenamento atual constante durante um mês completo. Introduza o tráfego esperado e os créditos disponíveis para este site depois de os outros sites utilizarem a sua parte.','{total} créditos/mês','{storage} para armazenamento e tarifa base','{overage} acima do limite','Excesso estimado: US${dollars}','25 créditos base + 150 por GiB-mês de espaço de base de dados + 3,75 por GiB-mês de ficheiros + 16 por 100.000 pedidos. A estimativa da base de dados exclui índices partilhados e sobrecarga. A tarifa base é partilhada entre projetos e deve ser contabilizada apenas uma vez para todo o site. Os limites mensais partilhados são 125 créditos para Plus, 375 para Pro e 125 por lugar Business. Os termos Enterprise variam. Esta previsão exclui subscrições, impostos, domínios personalizados e custos Vercel.','Preços do OpenAI Sites','Introduza valores não negativos para pedidos e créditos disponíveis.','A medição da base de dados não está disponível. Atualize a utilização para calcular uma previsão.','Alterar a palavra-passe termina a sessão desta conta em todos os navegadores e clientes API.','Defina uma nova palavra-passe para {name} ({email}) em {workspace}.','Redefinir a palavra-passe termina a sessão desta conta em todos os navegadores e clientes API.','Indisponível'],
  ar:['وافق على الوصول وأدِر المبلّغين في {workspace}.','رابط دخول المبلّغ','تصدير الإحصاءات','دعوة المبلّغين','إضافة مستخدم','تم استخدام {count} من {limit} مقاعد لمسؤولي المشروع.','الدور','الوصول','الإجراءات','مسؤول المشروع','مالك الموقع','نشط','محظور','بانتظار الموافقة','موافقة','رفض','حظر','إلغاء الحظر','تعذر تحميل الاستخدام.','أحجام مرفقات مساحة العمل والاستخدام التقديري لقاعدة البيانات حتى {date}.','قاعدة البيانات','بيانات صفوف مساحة العمل المقدّرة','لقطات الشاشة والصور','مقاطع الفيديو','ملفات أخرى','{count} ملف','{count} ملفات','رسوم استضافة Sites الحالية: 0 دولار أمريكي حتى 31 ديسمبر 2026.','توقع وفق أسعار Sites المقترحة لشهر يناير 2027 مع ثبات تخزين اليوم لشهر كامل. أدخل عدد الزيارات المتوقع والرصيد المتاح لهذا الموقع بعد استخدام المواقع الأخرى حصتها.','{total} رصيد/شهر','{storage} للتخزين والرسوم الأساسية','{overage} فوق المخصص','التجاوز المقدّر {dollars} دولار أمريكي','25 رصيدًا أساسيًا + 150 لكل GiB-شهر من مساحة قاعدة البيانات + 3.75 لكل GiB-شهر من الملفات + 16 لكل 100,000 طلب. يستبعد تقدير قاعدة البيانات الفهارس المشتركة والنفقات العامة. تُشارك الرسوم الأساسية بين المشاريع ويجب احتسابها مرة واحدة للموقع كله. المخصصات الشهرية المشتركة هي 125 رصيدًا لـ Plus و375 لـ Pro و125 لكل مقعد Business. تختلف شروط Enterprise. يستبعد هذا التوقع رسوم الاشتراك والضرائب والنطاقات المخصصة ورسوم Vercel.','أسعار OpenAI Sites','أدخل قيمًا غير سالبة للطلبات والرصيد المتاح.','قياس قاعدة البيانات غير متاح. حدّث الاستخدام لحساب التوقع.','يؤدي تغيير كلمة المرور إلى تسجيل خروج حساب مساحة العمل هذا من جميع المتصفحات وعملاء API.','عيّن كلمة مرور جديدة لـ {name} ({email}) في {workspace}.','يؤدي إعادة تعيين كلمة المرور إلى تسجيل خروج هذا الحساب من جميع المتصفحات وعملاء API.','غير متاح'],
  hi:['{workspace} के लिए पहुँच स्वीकृत करें और रिपोर्टरों को प्रबंधित करें।','रिपोर्टर साइन-इन लिंक','आँकड़े निर्यात करें','रिपोर्टरों को आमंत्रित करें','उपयोगकर्ता जोड़ें','{limit} में से {count} प्रोजेक्ट व्यवस्थापक स्थान उपयोग में हैं।','भूमिका','पहुँच','कार्रवाइयाँ','प्रोजेक्ट व्यवस्थापक','साइट स्वामी','सक्रिय','अवरुद्ध','स्वीकृति लंबित','स्वीकृत करें','अस्वीकार करें','अवरुद्ध करें','अवरोध हटाएँ','उपयोग लोड नहीं किया जा सका।','{date} तक कार्यस्थान अटैचमेंट आकार और अनुमानित डेटाबेस उपयोग।','डेटाबेस','अनुमानित कार्यस्थान पंक्ति डेटा','स्क्रीनशॉट और चित्र','वीडियो','अन्य फ़ाइलें','{count} फ़ाइल','{count} फ़ाइलें','वर्तमान Sites होस्टिंग शुल्क: 31 दिसंबर 2026 तक US$0।','प्रस्तावित जनवरी 2027 Sites दरों पर पूर्वानुमान, जिसमें आज का संग्रहण पूरे महीने स्थिर रखा गया है। अपेक्षित ट्रैफ़िक और अन्य साइटों द्वारा अपना हिस्सा उपयोग करने के बाद इस साइट के लिए उपलब्ध क्रेडिट दर्ज करें।','{total} क्रेडिट/माह','संग्रहण और आधार शुल्क के लिए {storage}','भत्ते से {overage} अधिक','अनुमानित अतिरिक्त शुल्क US${dollars}','25 आधार क्रेडिट + डेटाबेस स्थान के प्रति GiB-माह 150 + फ़ाइलों के प्रति GiB-माह 3.75 + प्रति 100,000 अनुरोध 16। डेटाबेस अनुमान में साझा इंडेक्स और डेटाबेस ओवरहेड शामिल नहीं हैं। आधार शुल्क प्रोजेक्टों में साझा है और पूरी साइट के लिए केवल एक बार गिना जाना चाहिए। साझा मासिक भत्ते Plus के लिए 125 क्रेडिट, Pro के लिए 375 और प्रति Business सीट 125 हैं। Enterprise शर्तें अलग हो सकती हैं। इस पूर्वानुमान में सदस्यता शुल्क, कर, कस्टम डोमेन और Vercel शुल्क शामिल नहीं हैं।','OpenAI Sites मूल्य निर्धारण','अनुरोधों और उपलब्ध क्रेडिट के लिए गैर-ऋणात्मक मान दर्ज करें।','डेटाबेस माप उपलब्ध नहीं है। पूर्वानुमान की गणना के लिए उपयोग रीफ़्रेश करें।','पासवर्ड बदलने पर यह कार्यस्थान खाता सभी ब्राउज़र और API क्लाइंट से साइन आउट हो जाएगा।','{workspace} में {name} ({email}) के लिए नया पासवर्ड सेट करें।','पासवर्ड रीसेट करने पर यह खाता सभी ब्राउज़र और API क्लाइंट से साइन आउट हो जाएगा।','अनुपलब्ध']
};
const remainingExportStatisticsTranslations = {
  ms:['Semua isu dalam projek ini pada masa muat turun, dikumpulkan mengikut status dan keutamaan semasa.','Muat turun Excel','Ringkasan berformat dan lembaran kerja kiraan isu.','Muat turun CSV','Satu baris bagi setiap status dan keutamaan, sedia digabungkan merentas projek.'],
  ja:['ダウンロード時点のこのプロジェクトの全課題を、現在のステータスと優先度別にまとめます。','Excel をダウンロード','書式付きの概要と課題件数のワークシート。','CSV をダウンロード','ステータスと優先度ごとに1行で、複数プロジェクトの結合に使用できます。'],
  ko:['다운로드 시점의 이 프로젝트 모든 이슈를 현재 상태와 우선순위별로 그룹화합니다.','Excel 다운로드','서식 있는 요약 및 이슈 수 워크시트입니다.','CSV 다운로드','상태와 우선순위별 한 행으로, 여러 프로젝트를 결합할 수 있습니다.'],
  pt:['Todos os problemas deste projeto no momento da transferência, agrupados pelo estado atual e prioridade.','Transferir Excel','Resumo formatado e folha de cálculo com contagens de problemas.','Transferir CSV','Uma linha por estado e prioridade, pronta para combinar entre projetos.'],
  ar:['جميع مشكلات هذا المشروع وقت التنزيل، مجمعة حسب الحالة الحالية والأولوية.','تنزيل Excel','ملخص منسق وورقة عمل بأعداد المشكلات.','تنزيل CSV','صف واحد لكل حالة وأولوية، جاهز للدمج بين المشاريع.'],
  hi:['डाउनलोड के समय इस प्रोजेक्ट की सभी समस्याएँ, वर्तमान स्थिति और प्राथमिकता के अनुसार समूहित।','Excel डाउनलोड करें','स्वरूपित सारांश और समस्या संख्याओं की वर्कशीट।','CSV डाउनलोड करें','प्रति स्थिति और प्राथमिकता एक पंक्ति, प्रोजेक्टों में संयोजित करने के लिए तैयार।']
};
for (const [code, values] of Object.entries(remainingExportStatisticsTranslations)) managementAndStorageTranslations[code].push(...values);
for (const [code, values] of Object.entries(managementAndStorageTranslations)) {
  if (values.length !== managementAndStorageKeys.length) throw Error('Incomplete management/storage translations for '+code);
  Object.assign(dictionaries[code], Object.fromEntries(managementAndStorageKeys.map((key,index)=>[key,values[index]])));
}

export const apiDocumentationKeys = [
  'Connect an AI assistant or development tool to your issue tracker.',
  'Use an approved reporter account for {workspace}. The token is valid only in this workspace. Send its name or email and password to receive a bearer token valid for 24 hours.',
  'Send {authorization} with each request. Read the issue before updating its status. The version field protects changes made by another tester.',
  'List open tickets, newest first, up to 500 a page.','Choose a page size from 1 to 500. Pass nextBefore from the previous page as before, and stop when it is null.',
  'Retrieve the description, evidence, and status history.',
  'Create a ticket with title, description, priority, and area. Optionally include assignee_id, due_date (YYYY-MM-DD), and due_time (HH:MM).',
  'List active workspace members by ID and name.',
  'Submit a status and the version you retrieved. Changing to Fixed also requires a comment explaining the fix or its cause.',
  'Send the current version and a comment of up to 4,000 characters.',
  'Send the current version. The issue is closed with an automatic comment that it does not need a fix because it was deleted. Only its reporter or an administrator may do this.',
  'Administrators can send the current version, priority, and an active workspace member’s assignee_id. Use null to unassign.',
  'Revoke every session for your workspace account.','Revoke the current token.',
  'Your coding agent needs separate access to the software repository and its tests. After it applies and verifies a repair, it can mark the ticket fixed.'
];
const apiDocumentationTranslations = {
  'zh-CN':['将 AI 助手或开发工具连接到您的问题跟踪器。','使用 {workspace} 中已获批准的报告人账户。令牌仅在此工作区有效。发送账户的姓名或电子邮箱和密码，即可获得有效期为 24 小时的持有者令牌。','每次请求都发送 {authorization}。更新状态前请先读取问题。version 字段可防止覆盖其他测试人员的更改。','列出待处理问题，最新的在前，每页最多 500 个。','选择 1 到 500 的每页数量。将上一页的 nextBefore 作为 before 传入，直到它为 null。','获取描述、证据和状态历史。','创建包含标题、描述、优先级和模块的问题。可选择包含 assignee_id、due_date (YYYY-MM-DD) 和 due_time (HH:MM)。','按 ID 和姓名列出活跃工作区成员。','提交状态和您获取的 version。更改为 Fixed 时还需提供说明修复方式或原因的评论。','发送当前 version 和最多 4,000 个字符的评论。','发送当前 version。问题将关闭，并自动添加评论说明该问题因已删除而无需修复。只有报告人或管理员可以执行此操作。','管理员可以发送当前 version、优先级和活跃工作区成员的 assignee_id。使用 null 可取消分配。','撤销您工作区账户的所有会话。','撤销当前令牌。','您的编码代理需要单独访问软件存储库及其测试。应用并验证修复后，它可以将问题标记为已修复。'],
  'zh-TW':['將 AI 助手或開發工具連接到您的問題追蹤器。','使用 {workspace} 中已核准的回報者帳戶。權杖僅在此工作區有效。傳送帳戶的姓名或電子郵件與密碼，即可取得有效期 24 小時的持有者權杖。','每次要求都傳送 {authorization}。更新狀態前請先讀取問題。version 欄位可防止覆寫其他測試人員的變更。','列出待處理問題，最新的在前，每頁最多 500 個。','選擇 1 到 500 的每頁數量。將上一頁的 nextBefore 作為 before 傳入，直到它為 null。','取得說明、證據與狀態記錄。','建立包含標題、說明、優先順序與模組的問題。可選擇包含 assignee_id、due_date (YYYY-MM-DD) 與 due_time (HH:MM)。','依 ID 與姓名列出啟用中的工作區成員。','提交狀態與您取得的 version。變更為 Fixed 時還必須提供說明修正方式或原因的留言。','傳送目前的 version 與最多 4,000 個字元的留言。','傳送目前的 version。問題將關閉，並自動新增留言說明該問題因已刪除而無需修正。只有回報者或管理員可以執行此操作。','管理員可以傳送目前的 version、優先順序與啟用中工作區成員的 assignee_id。使用 null 可取消指派。','撤銷您工作區帳戶的所有工作階段。','撤銷目前的權杖。','您的程式代理需要另外存取軟體存放庫及其測試。套用並驗證修正後，它可以將問題標記為已修正。'],
  de:['Verbinden Sie einen KI-Assistenten oder ein Entwicklungswerkzeug mit Ihrem Issue-Tracker.','Verwenden Sie ein genehmigtes Reporterkonto für {workspace}. Das Token gilt nur in diesem Arbeitsbereich. Senden Sie Name oder E-Mail-Adresse und Passwort, um ein 24 Stunden gültiges Bearer-Token zu erhalten.','Senden Sie bei jeder Anfrage {authorization}. Lesen Sie das Issue, bevor Sie seinen Status aktualisieren. Das Feld version schützt Änderungen anderer Tester.','Offene Tickets auflisten, neueste zuerst, höchstens 500 pro Seite.','Wählen Sie eine Seitengröße von 1 bis 500. Übergeben Sie nextBefore der vorherigen Seite als before, bis es null ist.','Beschreibung, Nachweise und Statusverlauf abrufen.','Ein Ticket mit Titel, Beschreibung, Priorität und Bereich erstellen. Optional assignee_id, due_date (YYYY-MM-DD) und due_time (HH:MM) angeben.','Aktive Arbeitsbereichsmitglieder nach ID und Name auflisten.','Einen Status und die abgerufene version senden. Beim Wechsel zu Fixed ist außerdem ein Kommentar zur Behebung oder Ursache erforderlich.','Die aktuelle version und einen Kommentar mit bis zu 4.000 Zeichen senden.','Die aktuelle version senden. Das Issue wird mit einem automatischen Kommentar geschlossen, dass es nicht behoben werden muss, weil es gelöscht wurde. Nur die meldende Person oder ein Administrator darf dies tun.','Administratoren können die aktuelle version, Priorität und assignee_id eines aktiven Arbeitsbereichsmitglieds senden. Mit null wird die Zuweisung aufgehoben.','Alle Sitzungen Ihres Arbeitsbereichskontos widerrufen.','Das aktuelle Token widerrufen.','Ihr Coding-Agent benötigt separaten Zugriff auf das Software-Repository und seine Tests. Nach Anwendung und Prüfung einer Reparatur kann er das Issue als behoben markieren.'],
  fr:['Connectez un assistant IA ou un outil de développement à votre suivi des problèmes.','Utilisez un compte rapporteur approuvé pour {workspace}. Le jeton n’est valable que dans cet espace. Envoyez son nom ou son e-mail et son mot de passe pour recevoir un jeton Bearer valable 24 heures.','Envoyez {authorization} avec chaque requête. Lisez le problème avant de mettre à jour son état. Le champ version protège les modifications effectuées par un autre testeur.','Lister les tickets ouverts, les plus récents d’abord, 500 au maximum par page.','Choisissez une taille de page de 1 à 500. Passez le nextBefore de la page précédente comme before, jusqu’à ce qu’il soit null.','Récupérer la description, les preuves et l’historique des états.','Créer un ticket avec un titre, une description, une priorité et un module. Incluez éventuellement assignee_id, due_date (YYYY-MM-DD) et due_time (HH:MM).','Lister les membres actifs de l’espace par identifiant et nom.','Envoyer un état et la version récupérée. Le passage à Fixed nécessite également un commentaire expliquant la correction ou sa cause.','Envoyer la version actuelle et un commentaire de 4 000 caractères maximum.','Envoyer la version actuelle. Le problème est fermé avec un commentaire automatique indiquant qu’il ne nécessite pas de correction car il a été supprimé. Seul son rapporteur ou un administrateur peut effectuer cette action.','Les administrateurs peuvent envoyer la version actuelle, la priorité et l’assignee_id d’un membre actif. Utilisez null pour annuler l’attribution.','Révoquer toutes les sessions de votre compte d’espace.','Révoquer le jeton actuel.','Votre agent de programmation doit disposer d’un accès distinct au dépôt du logiciel et à ses tests. Après avoir appliqué et vérifié une correction, il peut marquer le problème comme corrigé.'],
  es:['Conecta un asistente de IA o una herramienta de desarrollo a tu seguimiento de incidencias.','Usa una cuenta de informante aprobada para {workspace}. El token solo es válido en este espacio. Envía su nombre o correo y contraseña para recibir un token Bearer válido durante 24 horas.','Envía {authorization} con cada solicitud. Lee la incidencia antes de actualizar su estado. El campo version protege los cambios realizados por otro evaluador.','Listar tickets abiertos, los más recientes primero, hasta 500 por página.','Elige un tamaño de página de 1 a 500. Envía el nextBefore de la página anterior como before hasta que sea null.','Recuperar la descripción, las pruebas y el historial de estado.','Crear un ticket con título, descripción, prioridad y área. Opcionalmente incluye assignee_id, due_date (YYYY-MM-DD) y due_time (HH:MM).','Listar miembros activos del espacio por ID y nombre.','Enviar un estado y la version recuperada. Cambiar a Fixed también requiere un comentario que explique la corrección o su causa.','Enviar la version actual y un comentario de hasta 4.000 caracteres.','Enviar la version actual. La incidencia se cierra con un comentario automático que indica que no necesita corrección porque se eliminó. Solo su informante o un administrador puede hacerlo.','Los administradores pueden enviar la version actual, la prioridad y el assignee_id de un miembro activo. Usa null para quitar la asignación.','Revocar todas las sesiones de tu cuenta del espacio.','Revocar el token actual.','Tu agente de programación necesita acceso independiente al repositorio de software y sus pruebas. Después de aplicar y verificar una reparación, puede marcar la incidencia como corregida.'],
  ms:['Sambungkan pembantu AI atau alat pembangunan kepada penjejak isu anda.','Gunakan akaun pelapor yang diluluskan untuk {workspace}. Token hanya sah dalam ruang kerja ini. Hantar nama atau e-mel dan kata laluannya untuk menerima token pembawa yang sah selama 24 jam.','Hantar {authorization} dengan setiap permintaan. Baca isu sebelum mengemas kini statusnya. Medan version melindungi perubahan yang dibuat oleh penguji lain.','Senaraikan tiket terbuka, yang terbaharu dahulu, sehingga 500 setiap halaman.','Pilih saiz halaman dari 1 hingga 500. Hantar nextBefore daripada halaman sebelumnya sebagai before sehingga nilainya null.','Dapatkan perihalan, bukti dan sejarah status.','Cipta tiket dengan tajuk, perihalan, keutamaan dan bahagian. Sertakan assignee_id, due_date (YYYY-MM-DD) dan due_time (HH:MM) jika perlu.','Senaraikan ahli ruang kerja aktif mengikut ID dan nama.','Hantar status dan version yang anda dapatkan. Perubahan kepada Fixed juga memerlukan ulasan yang menerangkan pembaikan atau puncanya.','Hantar version semasa dan ulasan sehingga 4,000 aksara.','Hantar version semasa. Isu ditutup dengan ulasan automatik bahawa ia tidak perlu dibaiki kerana telah dipadamkan. Hanya pelapor atau pentadbir boleh melakukannya.','Pentadbir boleh menghantar version semasa, keutamaan dan assignee_id ahli ruang kerja aktif. Gunakan null untuk membuang tugasan.','Batalkan semua sesi untuk akaun ruang kerja anda.','Batalkan token semasa.','Ejen pengekodan anda memerlukan akses berasingan kepada repositori perisian dan ujiannya. Selepas menggunakan dan mengesahkan pembaikan, ejen boleh menandakan isu sebagai dibaiki.'],
  ja:['AI アシスタントまたは開発ツールを課題トラッカーに接続します。','{workspace}で承認済みの報告者アカウントを使用します。トークンはこのワークスペースでのみ有効です。名前またはメールアドレスとパスワードを送信すると、24時間有効な Bearer トークンを取得できます。','各リクエストで {authorization} を送信します。ステータスを更新する前に課題を読み取ってください。version フィールドは他のテスターによる変更を保護します。','未対応のチケットを新しい順に、1 ページ最大 500 件で一覧表示します。','ページサイズを 1〜500 で指定します。前のページの nextBefore を before として渡し、null になるまで続けます。','説明、証拠、ステータス履歴を取得します。','タイトル、説明、優先度、領域を指定してチケットを作成します。必要に応じて assignee_id、due_date (YYYY-MM-DD)、due_time (HH:MM) を含めます。','有効なワークスペースメンバーを ID と名前で一覧表示します。','取得した version とステータスを送信します。Fixed に変更する場合は、修正内容または原因を説明するコメントも必要です。','現在の version と4,000文字以内のコメントを送信します。','現在の version を送信します。課題は削除されたため修正不要であることを示す自動コメントとともにクローズされます。報告者または管理者のみ実行できます。','管理者は現在の version、優先度、有効なワークスペースメンバーの assignee_id を送信できます。割り当てを解除するには null を使用します。','ワークスペースアカウントのすべてのセッションを無効にします。','現在のトークンを無効にします。','コーディングエージェントにはソフトウェアリポジトリとテストへの別途アクセスが必要です。修正を適用して検証した後、課題を修正済みにできます。'],
  ko:['AI 도우미 또는 개발 도구를 이슈 트래커에 연결합니다.','{workspace}에서 승인된 보고자 계정을 사용하세요. 토큰은 이 작업 공간에서만 유효합니다. 이름 또는 이메일과 비밀번호를 보내면 24시간 유효한 Bearer 토큰을 받을 수 있습니다.','각 요청에 {authorization}을 보내세요. 상태를 업데이트하기 전에 이슈를 읽으세요. version 필드는 다른 테스터가 변경한 내용을 보호합니다.','열린 티켓을 최신순으로, 페이지당 최대 500개씩 나열합니다.','페이지 크기를 1에서 500 사이로 선택하세요. 이전 페이지의 nextBefore를 before로 전달하고, null이 될 때까지 계속하세요.','설명, 증거 및 상태 기록을 가져옵니다.','제목, 설명, 우선순위 및 영역으로 티켓을 만듭니다. 선택적으로 assignee_id, due_date (YYYY-MM-DD), due_time (HH:MM)을 포함하세요.','활성 작업 공간 구성원을 ID와 이름으로 나열합니다.','가져온 version과 상태를 보냅니다. Fixed로 변경하려면 수정 방법 또는 원인을 설명하는 댓글도 필요합니다.','현재 version과 최대 4,000자의 댓글을 보냅니다.','현재 version을 보냅니다. 이슈는 삭제되어 수정할 필요가 없다는 자동 댓글과 함께 닫힙니다. 보고자 또는 관리자만 이 작업을 수행할 수 있습니다.','관리자는 현재 version, 우선순위 및 활성 작업 공간 구성원의 assignee_id를 보낼 수 있습니다. 할당을 해제하려면 null을 사용하세요.','작업 공간 계정의 모든 세션을 취소합니다.','현재 토큰을 취소합니다.','코딩 에이전트에는 소프트웨어 저장소와 테스트에 대한 별도 액세스가 필요합니다. 수정 사항을 적용하고 검증한 후 이슈를 수정됨으로 표시할 수 있습니다.'],
  pt:['Ligue um assistente de IA ou uma ferramenta de desenvolvimento ao seu gestor de problemas.','Use uma conta de repórter aprovada para {workspace}. O token só é válido neste espaço. Envie o nome ou e-mail e a palavra-passe para receber um token Bearer válido durante 24 horas.','Envie {authorization} com cada pedido. Leia o problema antes de atualizar o estado. O campo version protege alterações feitas por outro testador.','Listar tickets abertos, os mais recentes primeiro, até 500 por página.','Escolha um tamanho de página de 1 a 500. Envie o nextBefore da página anterior como before até ser null.','Obter a descrição, as provas e o histórico de estado.','Criar um ticket com título, descrição, prioridade e área. Inclua opcionalmente assignee_id, due_date (YYYY-MM-DD) e due_time (HH:MM).','Listar membros ativos do espaço por ID e nome.','Enviar um estado e a version obtida. Alterar para Fixed também exige um comentário a explicar a correção ou a causa.','Enviar a version atual e um comentário até 4.000 caracteres.','Enviar a version atual. O problema é fechado com um comentário automático a indicar que não precisa de correção porque foi eliminado. Apenas o repórter ou um administrador pode fazê-lo.','Os administradores podem enviar a version atual, a prioridade e o assignee_id de um membro ativo. Use null para retirar a atribuição.','Revogar todas as sessões da sua conta do espaço.','Revogar o token atual.','O seu agente de programação precisa de acesso separado ao repositório do software e aos respetivos testes. Depois de aplicar e verificar uma correção, pode marcar o problema como corrigido.'],
  ar:['صِل مساعد ذكاء اصطناعي أو أداة تطوير بمتتبع المشكلات.','استخدم حساب مبلّغ معتمدًا في {workspace}. الرمز صالح في مساحة العمل هذه فقط. أرسل الاسم أو البريد الإلكتروني وكلمة المرور للحصول على رمز Bearer صالح لمدة 24 ساعة.','أرسل {authorization} مع كل طلب. اقرأ المشكلة قبل تحديث حالتها. يحمي حقل version التغييرات التي أجراها مختبِر آخر.','اعرض التذاكر المفتوحة، الأحدث أولًا، حتى 500 في كل صفحة.','اختر حجم صفحة من 1 إلى 500. مرّر nextBefore من الصفحة السابقة كقيمة before حتى تصبح null.','استرجع الوصف والأدلة وسجل الحالة.','أنشئ تذكرة بعنوان ووصف وأولوية ومنطقة. يمكنك تضمين assignee_id وdue_date (YYYY-MM-DD) وdue_time (HH:MM).','اعرض أعضاء مساحة العمل النشطين حسب المعرّف والاسم.','أرسل الحالة وversion الذي استرجعته. يتطلب التغيير إلى Fixed أيضًا تعليقًا يشرح الإصلاح أو سببه.','أرسل version الحالي وتعليقًا يصل إلى 4,000 حرف.','أرسل version الحالي. تُغلق المشكلة مع تعليق تلقائي بأنها لا تحتاج إلى إصلاح لأنها حُذفت. لا يمكن تنفيذ ذلك إلا بواسطة المبلّغ أو المسؤول.','يمكن للمسؤولين إرسال version الحالي والأولوية وassignee_id لعضو نشط. استخدم null لإلغاء التعيين.','ألغِ جميع جلسات حساب مساحة العمل.','ألغِ الرمز الحالي.','يحتاج وكيل البرمجة إلى وصول منفصل إلى مستودع البرنامج واختباراته. بعد تطبيق الإصلاح والتحقق منه، يمكنه وضع علامة تم الإصلاح على المشكلة.'],
  hi:['AI सहायक या विकास टूल को अपने समस्या ट्रैकर से जोड़ें।','{workspace} के लिए स्वीकृत रिपोर्टर खाते का उपयोग करें। टोकन केवल इस कार्यस्थान में मान्य है। 24 घंटे के लिए मान्य Bearer टोकन पाने हेतु नाम या ईमेल और पासवर्ड भेजें।','हर अनुरोध के साथ {authorization} भेजें। स्थिति अपडेट करने से पहले समस्या पढ़ें। version फ़ील्ड दूसरे परीक्षक द्वारा किए गए बदलावों की सुरक्षा करता है।','खुले टिकट सूचीबद्ध करें, नवीनतम पहले, प्रति पृष्ठ अधिकतम 500।','1 से 500 तक पृष्ठ आकार चुनें। पिछले पृष्ठ का nextBefore before के रूप में दें, जब तक वह null न हो जाए।','विवरण, प्रमाण और स्थिति इतिहास प्राप्त करें।','शीर्षक, विवरण, प्राथमिकता और क्षेत्र के साथ टिकट बनाएँ। वैकल्पिक रूप से assignee_id, due_date (YYYY-MM-DD) और due_time (HH:MM) शामिल करें।','सक्रिय कार्यस्थान सदस्यों को ID और नाम के अनुसार सूचीबद्ध करें।','प्राप्त version और स्थिति भेजें। Fixed में बदलने के लिए सुधार या उसके कारण को समझाने वाली टिप्पणी भी आवश्यक है।','वर्तमान version और अधिकतम 4,000 वर्ण की टिप्पणी भेजें।','वर्तमान version भेजें। समस्या एक स्वचालित टिप्पणी के साथ बंद हो जाती है कि इसे सुधार की आवश्यकता नहीं है क्योंकि इसे हटा दिया गया था। केवल रिपोर्टर या व्यवस्थापक ऐसा कर सकता है।','व्यवस्थापक वर्तमान version, प्राथमिकता और सक्रिय कार्यस्थान सदस्य का assignee_id भेज सकते हैं। असाइनमेंट हटाने के लिए null उपयोग करें।','अपने कार्यस्थान खाते के सभी सत्र रद्द करें।','वर्तमान टोकन रद्द करें।','आपके कोडिंग एजेंट को सॉफ़्टवेयर रिपॉज़िटरी और उसके परीक्षणों तक अलग पहुँच चाहिए। सुधार लागू और सत्यापित करने के बाद वह समस्या को ठीक की गई के रूप में चिह्नित कर सकता है।']
};
for (const [code, values] of Object.entries(apiDocumentationTranslations)) {
  if (values.length !== apiDocumentationKeys.length) throw Error('Incomplete API documentation translations for '+code);
  Object.assign(dictionaries[code], Object.fromEntries(apiDocumentationKeys.map((key,index)=>[key,values[index]])));
}

export const apiTokenKeys = [
  'Created {date}','Expired','Expired {date}','Expires {date}','Remove','Revoke','No API access tokens',
  'Create a named token for an AI assistant, script, or development tool.','Your API access tokens',
  'Tokens belong to your {workspace} account. A secret is shown only once when created.','Create token','Create an API access token',
  'Sign in with an approved workspace account to create and manage named tokens.',
  'Name this token for the AI assistant, script, or device that will use it. The secret is shown only once.',
  'Token name','Example: Release assistant','Expiration method','Validity period','Expiry date','{count} day','{count} days',
  'You can revoke the token at any time. Account blocking, password changes, and “Sign out everywhere” also revoke it.',
  'API access token created','{name} is ready. Copy it now—this secret will not be shown again.','Access token','New API access token',
  'Store this token in your tool’s secret manager. Anyone with the token can use your workspace access until it expires or is revoked.',
  'Done','Copy token','API access token copied','Token selected. Copy it before closing this window.',
  'Refresh API access and choose a token.','Remove API access token?','Revoke API access token?',
  '{name} will stop working immediately. This cannot be undone.','Remove token','Revoke token','API access token revoked'
];
const apiTokenTranslations = {
  'zh-CN':[
    '创建于 {date}','已过期','已于 {date} 过期','将于 {date} 过期','移除','撤销','没有 API 访问令牌',
    '为 AI 助手、脚本或开发工具创建命名令牌。','您的 API 访问令牌','令牌属于您的 {workspace} 账户。创建后密钥仅显示一次。','创建令牌','创建 API 访问令牌',
    '使用已获批准的工作区账户登录，以创建和管理命名令牌。','为将使用此令牌的 AI 助手、脚本或设备命名。密钥仅显示一次。','令牌名称','示例：发布助手','过期方式','有效期','过期日期','{count} 天','{count} 天',
    '您可以随时撤销令牌。账户被阻止、密码更改和“在所有设备上退出登录”也会撤销令牌。','API 访问令牌已创建','{name} 已准备就绪。请立即复制——此密钥不会再次显示。','访问令牌','新 API 访问令牌',
    '将此令牌存储在工具的密钥管理器中。任何拥有此令牌的人都可以使用您的工作区访问权限，直至其过期或被撤销。','完成','复制令牌','API 访问令牌已复制','令牌已选中。请在关闭此窗口前复制。','请刷新 API 访问并选择一个令牌。','移除 API 访问令牌？','撤销 API 访问令牌？','{name} 将立即停止工作。此操作无法撤销。','移除令牌','撤销令牌','API 访问令牌已撤销'
  ],
  'zh-TW':[
    '建立於 {date}','已過期','已於 {date} 過期','將於 {date} 到期','移除','撤銷','沒有 API 存取權杖',
    '為 AI 助手、指令碼或開發工具建立具名權杖。','您的 API 存取權杖','權杖屬於您的 {workspace} 帳戶。建立後密鑰只會顯示一次。','建立權杖','建立 API 存取權杖',
    '使用已核准的工作區帳戶登入，以建立及管理具名權杖。','為將使用此權杖的 AI 助手、指令碼或裝置命名。密鑰只會顯示一次。','權杖名稱','範例：發佈助手','到期方式','有效期間','到期日期','{count} 天','{count} 天',
    '您可以隨時撤銷權杖。帳戶遭封鎖、密碼變更及「在所有裝置上登出」也會撤銷權杖。','API 存取權杖已建立','{name} 已準備就緒。請立即複製——此密鑰不會再次顯示。','存取權杖','新的 API 存取權杖',
    '請將此權杖儲存在工具的密鑰管理器中。任何持有權杖的人都能使用您的工作區存取權，直到權杖到期或遭撤銷。','完成','複製權杖','API 存取權杖已複製','已選取權杖。請在關閉此視窗前複製。','請重新整理 API 存取並選擇權杖。','移除 API 存取權杖？','撤銷 API 存取權杖？','{name} 將立即停止運作。此操作無法復原。','移除權杖','撤銷權杖','API 存取權杖已撤銷'
  ],
  de:[
    'Erstellt am {date}','Abgelaufen','Am {date} abgelaufen','Läuft am {date} ab','Entfernen','Widerrufen','Keine API-Zugriffstokens',
    'Erstellen Sie ein benanntes Token für einen KI-Assistenten, ein Skript oder ein Entwicklungswerkzeug.','Ihre API-Zugriffstokens','Tokens gehören zu Ihrem {workspace}-Konto. Das Geheimnis wird bei der Erstellung nur einmal angezeigt.','Token erstellen','API-Zugriffstoken erstellen',
    'Melden Sie sich mit einem genehmigten Arbeitsbereichskonto an, um benannte Tokens zu erstellen und zu verwalten.','Benennen Sie dieses Token nach dem KI-Assistenten, Skript oder Gerät, das es verwendet. Das Geheimnis wird nur einmal angezeigt.','Tokenname','Beispiel: Release-Assistent','Ablaufmethode','Gültigkeitsdauer','Ablaufdatum','{count} Tag','{count} Tage',
    'Sie können das Token jederzeit widerrufen. Kontosperrung, Passwortänderungen und „Überall abmelden“ widerrufen es ebenfalls.','API-Zugriffstoken erstellt','{name} ist bereit. Kopieren Sie es jetzt – dieses Geheimnis wird nicht erneut angezeigt.','Zugriffstoken','Neues API-Zugriffstoken',
    'Speichern Sie dieses Token im Secret-Manager Ihres Werkzeugs. Jeder mit dem Token kann Ihren Arbeitsbereichszugriff verwenden, bis es abläuft oder widerrufen wird.','Fertig','Token kopieren','API-Zugriffstoken kopiert','Token ausgewählt. Kopieren Sie es, bevor Sie dieses Fenster schließen.','Aktualisieren Sie den API-Zugriff und wählen Sie ein Token.','API-Zugriffstoken entfernen?','API-Zugriffstoken widerrufen?','{name} funktioniert sofort nicht mehr. Dies kann nicht rückgängig gemacht werden.','Token entfernen','Token widerrufen','API-Zugriffstoken widerrufen'
  ],
  fr:[
    'Créé le {date}','Expiré','Expiré le {date}','Expire le {date}','Supprimer','Révoquer','Aucun jeton d’accès API',
    'Créez un jeton nommé pour un assistant IA, un script ou un outil de développement.','Vos jetons d’accès API','Les jetons appartiennent à votre compte {workspace}. Le secret n’est affiché qu’une seule fois lors de sa création.','Créer un jeton','Créer un jeton d’accès API',
    'Connectez-vous avec un compte d’espace approuvé pour créer et gérer des jetons nommés.','Nommez ce jeton d’après l’assistant IA, le script ou l’appareil qui l’utilisera. Le secret n’est affiché qu’une seule fois.','Nom du jeton','Exemple : assistant de publication','Mode d’expiration','Durée de validité','Date d’expiration','{count} jour','{count} jours',
    'Vous pouvez révoquer le jeton à tout moment. Le blocage du compte, les changements de mot de passe et « Se déconnecter partout » le révoquent également.','Jeton d’accès API créé','{name} est prêt. Copiez-le maintenant : ce secret ne sera plus affiché.','Jeton d’accès','Nouveau jeton d’accès API',
    'Stockez ce jeton dans le gestionnaire de secrets de votre outil. Toute personne qui le possède peut utiliser votre accès à l’espace jusqu’à son expiration ou sa révocation.','Terminé','Copier le jeton','Jeton d’accès API copié','Jeton sélectionné. Copiez-le avant de fermer cette fenêtre.','Actualisez l’accès API et choisissez un jeton.','Supprimer le jeton d’accès API ?','Révoquer le jeton d’accès API ?','{name} cessera immédiatement de fonctionner. Cette action est irréversible.','Supprimer le jeton','Révoquer le jeton','Jeton d’accès API révoqué'
  ],
  es:[
    'Creado el {date}','Caducado','Caducó el {date}','Caduca el {date}','Eliminar','Revocar','No hay tokens de acceso a la API',
    'Crea un token con nombre para un asistente de IA, script o herramienta de desarrollo.','Tus tokens de acceso a la API','Los tokens pertenecen a tu cuenta de {workspace}. El secreto solo se muestra una vez al crearlo.','Crear token','Crear un token de acceso a la API',
    'Inicia sesión con una cuenta aprobada del espacio para crear y gestionar tokens con nombre.','Pon a este token el nombre del asistente de IA, script o dispositivo que lo usará. El secreto solo se muestra una vez.','Nombre del token','Ejemplo: asistente de versiones','Método de caducidad','Periodo de validez','Fecha de caducidad','{count} día','{count} días',
    'Puedes revocar el token en cualquier momento. El bloqueo de la cuenta, los cambios de contraseña y «Cerrar sesión en todas partes» también lo revocan.','Token de acceso a la API creado','{name} está listo. Cópialo ahora: este secreto no volverá a mostrarse.','Token de acceso','Nuevo token de acceso a la API',
    'Guarda este token en el gestor de secretos de tu herramienta. Cualquiera que lo tenga podrá usar tu acceso al espacio hasta que caduque o sea revocado.','Listo','Copiar token','Token de acceso a la API copiado','Token seleccionado. Cópialo antes de cerrar esta ventana.','Actualiza el acceso a la API y elige un token.','¿Eliminar el token de acceso a la API?','¿Revocar el token de acceso a la API?','{name} dejará de funcionar de inmediato. Esta acción no se puede deshacer.','Eliminar token','Revocar token','Token de acceso a la API revocado'
  ],
  ms:[
    'Dicipta pada {date}','Tamat tempoh','Tamat tempoh pada {date}','Akan tamat tempoh pada {date}','Buang','Batalkan','Tiada token akses API',
    'Cipta token bernama untuk pembantu AI, skrip atau alat pembangunan.','Token akses API anda','Token dimiliki oleh akaun {workspace} anda. Rahsia hanya dipaparkan sekali semasa dicipta.','Cipta token','Cipta token akses API',
    'Log masuk dengan akaun ruang kerja yang diluluskan untuk mencipta dan mengurus token bernama.','Namakan token ini untuk pembantu AI, skrip atau peranti yang akan menggunakannya. Rahsia hanya dipaparkan sekali.','Nama token','Contoh: Pembantu keluaran','Kaedah tamat tempoh','Tempoh sah','Tarikh tamat tempoh','{count} hari','{count} hari',
    'Anda boleh membatalkan token pada bila-bila masa. Sekatan akaun, perubahan kata laluan dan “Log keluar di semua tempat” turut membatalkannya.','Token akses API dicipta','{name} sudah sedia. Salin sekarang—rahsia ini tidak akan dipaparkan lagi.','Token akses','Token akses API baharu',
    'Simpan token ini dalam pengurus rahsia alat anda. Sesiapa yang memiliki token boleh menggunakan akses ruang kerja anda sehingga token tamat tempoh atau dibatalkan.','Selesai','Salin token','Token akses API disalin','Token dipilih. Salin sebelum menutup tetingkap ini.','Muat semula akses API dan pilih token.','Buang token akses API?','Batalkan token akses API?','{name} akan berhenti berfungsi serta-merta. Tindakan ini tidak boleh dibuat asal.','Buang token','Batalkan token','Token akses API dibatalkan'
  ],
  ja:[
    '作成日: {date}','期限切れ','{date} に期限切れ','有効期限: {date}','削除','無効化','API アクセストークンはありません',
    'AI アシスタント、スクリプト、または開発ツール用の名前付きトークンを作成します。','API アクセストークン','トークンは {workspace} アカウントに属します。シークレットは作成時に一度だけ表示されます。','トークンを作成','API アクセストークンを作成',
    '承認済みのワークスペースアカウントでサインインして、名前付きトークンを作成・管理します。','このトークンを使用する AI アシスタント、スクリプト、またはデバイスの名前を付けます。シークレットは一度だけ表示されます。','トークン名','例: リリースアシスタント','有効期限の指定方法','有効期間','有効期限日','{count} 日','{count} 日',
    'トークンはいつでも無効化できます。アカウントのブロック、パスワードの変更、「すべての場所からサインアウト」でも無効化されます。','API アクセストークンを作成しました','{name} の準備ができました。今すぐコピーしてください。このシークレットは再表示されません。','アクセストークン','新しい API アクセストークン',
    'このトークンをツールのシークレットマネージャーに保存してください。トークンを持つ人は、有効期限切れまたは無効化されるまでワークスペースへのアクセスを使用できます。','完了','トークンをコピー','API アクセストークンをコピーしました','トークンを選択しました。このウィンドウを閉じる前にコピーしてください。','API アクセスを更新してトークンを選択してください。','API アクセストークンを削除しますか？','API アクセストークンを無効化しますか？','{name} は直ちに機能しなくなります。この操作は取り消せません。','トークンを削除','トークンを無効化','API アクセストークンを無効化しました'
  ],
  ko:[
    '생성일: {date}','만료됨','{date}에 만료됨','만료일: {date}','제거','취소','API 액세스 토큰 없음',
    'AI 도우미, 스크립트 또는 개발 도구용 이름 있는 토큰을 만드세요.','내 API 액세스 토큰','토큰은 {workspace} 계정에 속합니다. 비밀 값은 생성할 때 한 번만 표시됩니다.','토큰 만들기','API 액세스 토큰 만들기',
    '승인된 작업 공간 계정으로 로그인하여 이름 있는 토큰을 만들고 관리하세요.','이 토큰을 사용할 AI 도우미, 스크립트 또는 기기의 이름을 지정하세요. 비밀 값은 한 번만 표시됩니다.','토큰 이름','예: 릴리스 도우미','만료 방식','유효 기간','만료 날짜','{count}일','{count}일',
    '토큰은 언제든지 취소할 수 있습니다. 계정 차단, 비밀번호 변경 및 “모든 곳에서 로그아웃”도 토큰을 취소합니다.','API 액세스 토큰 생성됨','{name} 준비가 완료되었습니다. 지금 복사하세요. 이 비밀 값은 다시 표시되지 않습니다.','액세스 토큰','새 API 액세스 토큰',
    '이 토큰을 도구의 비밀 관리자에 저장하세요. 토큰을 가진 사람은 만료되거나 취소될 때까지 작업 공간 액세스를 사용할 수 있습니다.','완료','토큰 복사','API 액세스 토큰 복사됨','토큰이 선택되었습니다. 이 창을 닫기 전에 복사하세요.','API 액세스를 새로 고치고 토큰을 선택하세요.','API 액세스 토큰을 제거할까요?','API 액세스 토큰을 취소할까요?','{name}은(는) 즉시 작동을 멈춥니다. 이 작업은 취소할 수 없습니다.','토큰 제거','토큰 취소','API 액세스 토큰 취소됨'
  ],
  pt:[
    'Criado em {date}','Expirado','Expirado em {date}','Expira em {date}','Remover','Revogar','Sem tokens de acesso API',
    'Crie um token com nome para um assistente de IA, script ou ferramenta de desenvolvimento.','Os seus tokens de acesso API','Os tokens pertencem à sua conta de {workspace}. O segredo é mostrado apenas uma vez quando é criado.','Criar token','Criar um token de acesso API',
    'Inicie sessão com uma conta aprovada do espaço para criar e gerir tokens com nome.','Dê a este token o nome do assistente de IA, script ou dispositivo que o utilizará. O segredo é mostrado apenas uma vez.','Nome do token','Exemplo: Assistente de versões','Método de expiração','Período de validade','Data de expiração','{count} dia','{count} dias',
    'Pode revogar o token a qualquer momento. O bloqueio da conta, alterações da palavra-passe e “Terminar sessão em todo o lado” também o revogam.','Token de acesso API criado','{name} está pronto. Copie-o agora — este segredo não voltará a ser mostrado.','Token de acesso','Novo token de acesso API',
    'Guarde este token no gestor de segredos da sua ferramenta. Qualquer pessoa com o token pode usar o seu acesso ao espaço até este expirar ou ser revogado.','Concluído','Copiar token','Token de acesso API copiado','Token selecionado. Copie-o antes de fechar esta janela.','Atualize o acesso API e escolha um token.','Remover o token de acesso API?','Revogar o token de acesso API?','{name} deixará de funcionar imediatamente. Esta ação não pode ser anulada.','Remover token','Revogar token','Token de acesso API revogado'
  ],
  ar:[
    'أُنشئ في {date}','منتهي الصلاحية','انتهت صلاحيته في {date}','تنتهي صلاحيته في {date}','إزالة','إلغاء','لا توجد رموز وصول API',
    'أنشئ رمزًا مسمى لمساعد ذكاء اصطناعي أو برنامج نصي أو أداة تطوير.','رموز وصول API الخاصة بك','تنتمي الرموز إلى حسابك في {workspace}. لا يُعرض السر إلا مرة واحدة عند إنشائه.','إنشاء رمز','إنشاء رمز وصول API',
    'سجّل الدخول بحساب مساحة عمل معتمد لإنشاء الرموز المسماة وإدارتها.','سمِّ هذا الرمز باسم مساعد الذكاء الاصطناعي أو البرنامج النصي أو الجهاز الذي سيستخدمه. لا يُعرض السر إلا مرة واحدة.','اسم الرمز','مثال: مساعد الإصدار','طريقة انتهاء الصلاحية','مدة الصلاحية','تاريخ انتهاء الصلاحية','{count} يوم','{count} أيام',
    'يمكنك إلغاء الرمز في أي وقت. يؤدي حظر الحساب وتغيير كلمة المرور و«تسجيل الخروج من كل مكان» إلى إلغائه أيضًا.','تم إنشاء رمز وصول API','{name} جاهز. انسخه الآن—لن يُعرض هذا السر مرة أخرى.','رمز الوصول','رمز وصول API جديد',
    'احفظ هذا الرمز في مدير الأسرار بأداتك. يمكن لأي شخص يملك الرمز استخدام وصولك إلى مساحة العمل حتى تنتهي صلاحيته أو يُلغى.','تم','نسخ الرمز','تم نسخ رمز وصول API','تم تحديد الرمز. انسخه قبل إغلاق هذه النافذة.','حدّث وصول API واختر رمزًا.','إزالة رمز وصول API؟','إلغاء رمز وصول API؟','سيتوقف {name} عن العمل فورًا. لا يمكن التراجع عن هذا الإجراء.','إزالة الرمز','إلغاء الرمز','تم إلغاء رمز وصول API'
  ],
  hi:[
    '{date} को बनाया गया','समाप्त','{date} को समाप्त हुआ','{date} को समाप्त होगा','हटाएँ','रद्द करें','कोई API पहुँच टोकन नहीं',
    'AI सहायक, स्क्रिप्ट या विकास टूल के लिए नामित टोकन बनाएँ।','आपके API पहुँच टोकन','टोकन आपके {workspace} खाते से संबंधित हैं। बनाते समय गुप्त मान केवल एक बार दिखाया जाता है।','टोकन बनाएँ','API पहुँच टोकन बनाएँ',
    'नामित टोकन बनाने और प्रबंधित करने के लिए स्वीकृत कार्यस्थान खाते से साइन इन करें।','इस टोकन को उपयोग करने वाले AI सहायक, स्क्रिप्ट या डिवाइस का नाम दें। गुप्त मान केवल एक बार दिखाया जाता है।','टोकन का नाम','उदाहरण: रिलीज़ सहायक','समाप्ति विधि','वैधता अवधि','समाप्ति तिथि','{count} दिन','{count} दिन',
    'आप किसी भी समय टोकन रद्द कर सकते हैं। खाता अवरोध, पासवर्ड बदलाव और “हर जगह से साइन आउट” भी इसे रद्द कर देते हैं।','API पहुँच टोकन बनाया गया','{name} तैयार है। इसे अभी कॉपी करें—यह गुप्त मान फिर नहीं दिखाया जाएगा।','पहुँच टोकन','नया API पहुँच टोकन',
    'इस टोकन को अपने टूल के गुप्त प्रबंधक में रखें। टोकन वाला कोई भी व्यक्ति इसके समाप्त या रद्द होने तक आपके कार्यस्थान की पहुँच उपयोग कर सकता है।','पूर्ण','टोकन कॉपी करें','API पहुँच टोकन कॉपी किया गया','टोकन चुना गया। यह विंडो बंद करने से पहले इसे कॉपी करें।','API पहुँच रीफ़्रेश करें और एक टोकन चुनें।','API पहुँच टोकन हटाएँ?','API पहुँच टोकन रद्द करें?','{name} तुरंत काम करना बंद कर देगा। इसे पूर्ववत नहीं किया जा सकता।','टोकन हटाएँ','टोकन रद्द करें','API पहुँच टोकन रद्द किया गया'
  ]
};
for (const [code, values] of Object.entries(apiTokenTranslations)) {
  if (values.length !== apiTokenKeys.length) throw Error('Incomplete API token translations for '+code);
  Object.assign(dictionaries[code], Object.fromEntries(apiTokenKeys.map((key,index)=>[key,values[index]])));
}

const freeWorkspaceKeys = [
  'Create free workspace','Verify email','Verification code','I have a verification code','Send verification code',
  'Enter the code from your email and choose your administrator credentials.',
  'Includes {storage} MiB of attachment storage and {issues} total issues, including fixed and closed issues.',
  'Verification email is unavailable. Please try again later.','Verification code is invalid or expired.',
  'This workspace has reached its issue limit. Fixed and closed issues count toward the limit.'
];
const freeWorkspaceTranslations = {
  'zh-CN':['创建免费工作区','验证邮箱','验证码','我已有验证码','发送验证码','输入邮件中的验证码，并设置管理员用户名和密码。','包含 {storage} MiB 附件空间，最多 {issues} 个问题（含已修复和已关闭的问题）。','暂时无法发送验证邮件，请稍后重试。','验证码无效或已过期。','工作区已达到问题上限。已修复和已关闭的问题也计入总数。'],
  'zh-TW':['建立免費工作區','驗證電子郵件','驗證碼','我已有驗證碼','傳送驗證碼','輸入電子郵件中的驗證碼，並設定管理員名稱和密碼。','含 {storage} MiB 附件空間，最多 {issues} 個問題（含已修復及已關閉的問題）。','暫時無法傳送驗證郵件，請稍後再試。','驗證碼無效或已過期。','工作區已達問題上限。已修復和已關閉的問題也計入總數。'],
  de:['Kostenlosen Arbeitsbereich erstellen','E-Mail bestätigen','Bestätigungscode','Ich habe einen Bestätigungscode','Bestätigungscode senden','Gib den Code aus der E-Mail ein und wähle deine Administrator-Zugangsdaten.','Enthält {storage} MiB für Anhänge und insgesamt {issues} Tickets, einschließlich behobener und geschlossener Tickets.','Die Bestätigungsmail ist derzeit nicht verfügbar. Bitte später erneut versuchen.','Der Bestätigungscode ist ungültig oder abgelaufen.','Das Ticketlimit ist erreicht. Behobene und geschlossene Tickets zählen mit.'],
  fr:['Créer un espace gratuit','Vérifier l’adresse e-mail','Code de vérification','J’ai un code de vérification','Envoyer le code','Saisissez le code reçu par e-mail et choisissez vos identifiants d’administration.','Comprend {storage} Mio pour les pièces jointes et {issues} tickets au total, tickets corrigés et fermés inclus.','L’envoi du code est indisponible. Réessayez plus tard.','Le code est invalide ou a expiré.','La limite de tickets est atteinte. Les tickets corrigés et fermés sont comptabilisés.'],
  es:['Crear espacio gratuito','Verificar correo','Código de verificación','Tengo un código de verificación','Enviar código','Introduce el código del correo y elige tus credenciales de administrador.','Incluye {storage} MiB para adjuntos y {issues} incidencias en total, incluidas las corregidas y cerradas.','No se puede enviar el correo de verificación. Inténtalo más tarde.','El código no es válido o ha caducado.','Se alcanzó el límite de incidencias. Las corregidas y cerradas también cuentan.'],
  ms:['Cipta ruang kerja percuma','Sahkan e-mel','Kod pengesahan','Saya ada kod pengesahan','Hantar kod pengesahan','Masukkan kod daripada e-mel dan pilih nama serta kata laluan pentadbir.','Termasuk {storage} MiB untuk lampiran dan {issues} isu keseluruhan, termasuk isu yang dibaiki dan ditutup.','E-mel pengesahan tidak tersedia. Cuba lagi kemudian.','Kod tidak sah atau telah tamat tempoh.','Had isu telah dicapai. Isu yang dibaiki dan ditutup turut dikira.'],
  ja:['無料ワークスペースを作成','メールアドレスを確認','確認コード','確認コードを持っています','確認コードを送信','メールの確認コードを入力し、管理者名とパスワードを設定してください。','添付ファイルは {storage} MiB まで、課題は修正済み・終了を含め合計 {issues} 件までです。','確認メールを送信できません。後でもう一度お試しください。','確認コードが無効か期限切れです。','課題の上限に達しました。修正済み・終了の課題も含まれます。'],
  ko:['무료 작업 공간 만들기','이메일 인증','인증 코드','인증 코드가 있습니다','인증 코드 보내기','이메일의 코드를 입력하고 관리자 이름과 비밀번호를 설정하세요.','첨부 파일 {storage} MiB와 수정 및 종료된 이슈를 포함해 총 {issues}개의 이슈를 제공합니다.','인증 메일을 보낼 수 없습니다. 나중에 다시 시도하세요.','인증 코드가 잘못되었거나 만료되었습니다.','이슈 한도에 도달했습니다. 수정 및 종료된 이슈도 포함됩니다.'],
  pt:['Criar espaço gratuito','Verificar e-mail','Código de verificação','Tenho um código de verificação','Enviar código','Introduza o código recebido por e-mail e escolha as credenciais de administrador.','Inclui {storage} MiB para anexos e {issues} ocorrências no total, incluindo as corrigidas e encerradas.','O envio do e-mail está indisponível. Tente mais tarde.','O código é inválido ou expirou.','O limite de ocorrências foi atingido. As corrigidas e encerradas também contam.'],
  ar:['إنشاء مساحة عمل مجانية','التحقق من البريد الإلكتروني','رمز التحقق','لدي رمز تحقق','إرسال رمز التحقق','أدخل الرمز المرسل إلى بريدك واختر اسم المسؤول وكلمة مروره.','تتضمن {storage} ميبيبايت للمرفقات و{issues} مشكلة إجمالاً، بما فيها المشكلات التي تم إصلاحها وإغلاقها.','يتعذر إرسال بريد التحقق. حاول لاحقًا.','رمز التحقق غير صالح أو منتهي الصلاحية.','بلغت مساحة العمل الحد الأقصى للمشكلات. يشمل العدد المشكلات التي تم إصلاحها وإغلاقها.'],
  hi:['मुफ़्त कार्यस्थान बनाएँ','ईमेल सत्यापित करें','सत्यापन कोड','मेरे पास सत्यापन कोड है','सत्यापन कोड भेजें','ईमेल से कोड दर्ज करें और अपना व्यवस्थापक नाम और पासवर्ड चुनें।','अटैचमेंट के लिए {storage} MiB और कुल {issues} समस्याएँ शामिल हैं। ठीक और बंद की गई समस्याएँ भी गिनी जाती हैं।','सत्यापन ईमेल नहीं भेजा जा सकता। बाद में फिर कोशिश करें।','सत्यापन कोड अमान्य है या उसकी अवधि समाप्त हो गई है।','कार्यस्थान की समस्या सीमा पूरी हो गई है। ठीक और बंद की गई समस्याएँ भी गिनी जाती हैं।']
};
for (const [code, values] of Object.entries(freeWorkspaceTranslations)) {
  Object.assign(dictionaries[code],Object.fromEntries(freeWorkspaceKeys.map((key,index)=>[key,values[index]])));
}

const uploadKeys = ["Uploading attachments…", "Saving ticket…", "Upload interrupted. Check your connection and try again."];
const uploadTranslations = {
  'zh-CN': ["正在上传附件…", "正在保存工单…", "上传中断。请检查网络连接后重试。"],
  'zh-TW': ["正在上傳附件…", "正在儲存工單…", "上傳中斷。請檢查網路連線後再試一次。"],
  'de': ["Anhänge werden hochgeladen…", "Ticket wird gespeichert…", "Der Upload wurde unterbrochen. Prüfen Sie Ihre Verbindung und versuchen Sie es erneut."],
  'fr': ["Envoi des pièces jointes…", "Enregistrement du ticket…", "L’envoi a été interrompu. Vérifiez votre connexion et réessayez."],
  'es': ["Subiendo archivos adjuntos…", "Guardando el ticket…", "La carga se ha interrumpido. Comprueba tu conexión e inténtalo de nuevo."],
  'ms': ["Sedang memuat naik lampiran…", "Sedang menyimpan tiket…", "Muat naik terganggu. Semak sambungan anda dan cuba lagi."],
  'ja': ["添付ファイルをアップロード中…", "チケットを保存中…", "アップロードが中断されました。接続を確認してもう一度お試しください。"],
  'ko': ["첨부 파일 업로드 중…", "티켓 저장 중…", "업로드가 중단되었습니다. 연결을 확인하고 다시 시도하세요."],
  'pt': ["Enviando anexos…", "Salvando o ticket…", "O envio foi interrompido. Verifique sua conexão e tente novamente."],
  'ar': ["جارٍ رفع المرفقات…", "جارٍ حفظ التذكرة…", "توقف الرفع. تحقّق من اتصالك وحاول مجددًا."],
  'hi': ["अटैचमेंट अपलोड हो रहे हैं…", "टिकट सहेजा जा रहा है…", "अपलोड रुक गया। अपना कनेक्शन जाँचें और फिर कोशिश करें।"],
};
for (const [code, values] of Object.entries(uploadTranslations)) {
  Object.assign(dictionaries[code],Object.fromEntries(uploadKeys.map((key,index)=>[key,values[index]])));
}

const passwordRuleKeys = [
  "Password rules",
  "Minimum password length",
  "Require an uppercase letter",
  "Require a lowercase letter",
  "Require a number",
  "Require a symbol",
  "Changes apply when a password is created, reset, or changed. Existing passwords continue to work.",
  "Password rules: {rules}",
  "At least {count} characters",
  "uppercase",
  "lowercase",
  "number",
  "symbol"
];
const passwordRuleTranslations = {
  'zh-CN':["密码规则","密码最小长度","必须包含大写字母","必须包含小写字母","必须包含数字","必须包含符号","新规则在创建、重置或更改密码时生效。现有密码仍可使用。","密码规则：{rules}","至少 {count} 个字符","大写字母","小写字母","数字","符号"],
  'zh-TW':["密碼規則","密碼最短長度","必須包含大寫字母","必須包含小寫字母","必須包含數字","必須包含符號","新規則會在建立、重設或變更密碼時生效。現有密碼仍可使用。","密碼規則：{rules}","至少 {count} 個字元","大寫字母","小寫字母","數字","符號"],
  'de':["Passwortregeln","Mindestlänge des Passworts","Großbuchstaben verlangen","Kleinbuchstaben verlangen","Ziffer verlangen","Sonderzeichen verlangen","Änderungen gelten beim Erstellen, Zurücksetzen oder Ändern eines Passworts. Bestehende Passwörter bleiben gültig.","Passwortregeln: {rules}","Mindestens {count} Zeichen","Großbuchstabe","Kleinbuchstabe","Ziffer","Sonderzeichen"],
  'fr':["Règles de mot de passe","Longueur minimale du mot de passe","Exiger une majuscule","Exiger une minuscule","Exiger un chiffre","Exiger un caractère spécial","Les changements s’appliquent lors de la création, de la réinitialisation ou de la modification d’un mot de passe. Les mots de passe existants restent valides.","Règles de mot de passe : {rules}","Au moins {count} caractères","majuscule","minuscule","chiffre","caractère spécial"],
  'es':["Reglas de contraseña","Longitud mínima de la contraseña","Exigir una letra mayúscula","Exigir una letra minúscula","Exigir un número","Exigir un símbolo","Los cambios se aplican al crear, restablecer o cambiar una contraseña. Las contraseñas existentes siguen siendo válidas.","Reglas de contraseña: {rules}","Al menos {count} caracteres","mayúscula","minúscula","número","símbolo"],
  'ms':["Peraturan kata laluan","Panjang minimum kata laluan","Wajibkan huruf besar","Wajibkan huruf kecil","Wajibkan nombor","Wajibkan simbol","Perubahan berkuat kuasa apabila kata laluan dicipta, ditetapkan semula atau ditukar. Kata laluan sedia ada masih boleh digunakan.","Peraturan kata laluan: {rules}","Sekurang-kurangnya {count} aksara","huruf besar","huruf kecil","nombor","simbol"],
  'ja':["パスワードのルール","パスワードの最小文字数","英大文字を必須にする","英小文字を必須にする","数字を必須にする","記号を必須にする","変更はパスワードの作成、再設定、変更時に適用されます。既存のパスワードは引き続き使用できます。","パスワードのルール：{rules}","{count} 文字以上","英大文字","英小文字","数字","記号"],
  'ko':["비밀번호 규칙","비밀번호 최소 길이","영문 대문자 필수","영문 소문자 필수","숫자 필수","기호 필수","변경 사항은 비밀번호를 만들거나 재설정하거나 변경할 때 적용됩니다. 기존 비밀번호는 계속 사용할 수 있습니다.","비밀번호 규칙: {rules}","최소 {count}자","영문 대문자","영문 소문자","숫자","기호"],
  'pt':["Regras de senha","Comprimento mínimo da senha","Exigir uma letra maiúscula","Exigir uma letra minúscula","Exigir um número","Exigir um símbolo","As alterações se aplicam ao criar, redefinir ou alterar uma senha. As senhas existentes continuam válidas.","Regras de senha: {rules}","Pelo menos {count} caracteres","maiúscula","minúscula","número","símbolo"],
  'ar':["قواعد كلمة المرور","الحد الأدنى لطول كلمة المرور","اشتراط حرف كبير","اشتراط حرف صغير","اشتراط رقم","اشتراط رمز","تُطبَّق التغييرات عند إنشاء كلمة مرور أو إعادة تعيينها أو تغييرها. وتظل كلمات المرور الحالية صالحة.","قواعد كلمة المرور: {rules}","{count} أحرف على الأقل","حرف كبير","حرف صغير","رقم","رمز"],
  'hi':["पासवर्ड के नियम","पासवर्ड की न्यूनतम लंबाई","अंग्रेज़ी का एक बड़ा अक्षर अनिवार्य करें","अंग्रेज़ी का एक छोटा अक्षर अनिवार्य करें","एक अंक अनिवार्य करें","एक विशेष चिह्न अनिवार्य करें","बदले हुए नियम पासवर्ड बनाने, रीसेट करने या बदलने पर लागू होते हैं। मौजूदा पासवर्ड काम करते रहेंगे।","पासवर्ड के नियम: {rules}","कम से कम {count} वर्ण","बड़ा अक्षर","छोटा अक्षर","अंक","विशेष चिह्न"],
};
for (const [code, values] of Object.entries(passwordRuleTranslations)) {
  Object.assign(dictionaries[code],Object.fromEntries(passwordRuleKeys.map((key,index)=>[key,values[index]])));
}

const settingsConflict='These project settings changed. Reopen Project settings and review the latest values.';
const settingsReload='Reload project settings';
for(const [code,[conflict,reload]] of Object.entries({
  'zh-CN':['项目设置已更改。请重新打开项目设置以查看最新值。','重新加载项目设置'],
  'zh-TW':['專案設定已變更。請重新開啟專案設定以查看最新值。','重新載入專案設定'],
  de:['Die Projekteinstellungen wurden geändert. Öffne sie erneut und prüfe die aktuellen Werte.','Projekteinstellungen neu laden'],
  fr:['Les paramètres du projet ont changé. Rouvrez-les pour vérifier les valeurs actuelles.','Recharger les paramètres du projet'],
  es:['La configuración del proyecto ha cambiado. Vuelve a abrirla para revisar los valores actuales.','Recargar la configuración del proyecto'],
  ms:['Tetapan projek telah berubah. Buka semula tetapan projek untuk menyemak nilai terkini.','Muat semula tetapan projek'],
  ja:['プロジェクト設定が変更されました。設定を開き直して最新の値を確認してください。','プロジェクト設定を再読み込み'],
  ko:['프로젝트 설정이 변경되었습니다. 설정을 다시 열어 최신 값을 확인하세요.','프로젝트 설정 다시 불러오기'],
  pt:['As configurações do projeto mudaram. Abra-as novamente para verificar os valores atuais.','Recarregar configurações do projeto'],
  ar:['تغيّرت إعدادات المشروع. افتح الإعدادات مجددًا لمراجعة القيم الحالية.','إعادة تحميل إعدادات المشروع'],
  hi:['प्रोजेक्ट सेटिंग बदल गई हैं। नवीनतम मान देखने के लिए सेटिंग फिर खोलें।','प्रोजेक्ट सेटिंग फिर लोड करें'],
})){
  dictionaries[code][settingsConflict]=conflict;
  dictionaries[code][settingsReload]=reload;
}

const authenticatorKeys = [
  'Two-step verification', 'Set up authenticator', 'Remove authenticator', 'Authenticator or recovery code',
  'Enter an authenticator or recovery code.', 'Check your authenticator or recovery code.',
  'Add an account in your authenticator using this setup key, then enter its six-digit code.',
  'Setup key', 'Authenticator code', 'Enable two-step verification', 'Save your recovery codes',
  'Store these codes in a safe place. Each code can replace your authenticator once when signing in.',
  'Two-step verification removed. Sign in again.', 'Authenticator setup is unavailable. Contact your site owner.',
  'Authenticator setup expired. Start again.', 'Manage two-step verification from a signed-in browser session.',
  'Account access or invitation settings changed. Refresh User management.',
];
const authenticatorTranslations = {
  'zh-CN':[
    '两步验证','设置身份验证器','移除身份验证器','验证码或恢复码','请输入身份验证器生成的验证码或恢复码。','请检查验证码或恢复码。',
    '使用此设置密钥在身份验证器中添加账户，然后输入生成的六位数验证码。','设置密钥','身份验证器验证码','启用两步验证','保存恢复码',
    '请将这些恢复码存放在安全的地方。每个恢复码可代替身份验证器登录一次。','两步验证已移除。请重新登录。','无法设置身份验证器。请联系站点所有者。','身份验证器设置已过期。请重新开始。',
    '请在已登录的浏览器中管理两步验证。','账户访问权限或邀请设置已更改。请刷新用户管理页面。',
  ],
  'zh-TW':[
    '兩步驟驗證','設定驗證器','移除驗證器','驗證碼或復原碼','請輸入驗證器產生的驗證碼或復原碼。','請檢查驗證碼或復原碼。',
    '使用此設定金鑰在驗證器中新增帳戶，然後輸入產生的六位數驗證碼。','設定金鑰','驗證器代碼','啟用兩步驟驗證','儲存復原碼',
    '請將這些復原碼保存在安全的地方。每組復原碼可代替驗證器登入一次。','兩步驟驗證已移除。請重新登入。','無法設定驗證器。請聯絡網站擁有者。','驗證器設定已過期。請重新開始。',
    '請在已登入的瀏覽器中管理兩步驟驗證。','帳戶存取權限或邀請設定已變更。請重新整理使用者管理頁面。',
  ],
  de:[
    'Bestätigung in zwei Schritten','Authenticator einrichten','Authenticator entfernen','Authenticator- oder Wiederherstellungscode','Gib einen Authenticator- oder Wiederherstellungscode ein.','Prüfe deinen Authenticator- oder Wiederherstellungscode.',
    'Füge in deiner Authenticator-App mit diesem Einrichtungsschlüssel ein Konto hinzu und gib dann den sechsstelligen Code ein.','Einrichtungsschlüssel','Authenticator-Code','Bestätigung in zwei Schritten aktivieren','Wiederherstellungscodes speichern',
    'Bewahre diese Codes sicher auf. Jeden Code kannst du einmal anstelle deines Authenticators zur Anmeldung verwenden.','Bestätigung in zwei Schritten entfernt. Melde dich erneut an.','Der Authenticator kann nicht eingerichtet werden. Wende dich an den Websitebetreiber.','Die Einrichtung ist abgelaufen. Beginne erneut.',
    'Verwalte die Bestätigung in zwei Schritten in einer angemeldeten Browsersitzung.','Der Kontozugriff oder die Einladungseinstellungen haben sich geändert. Lade die Benutzerverwaltung neu.',
  ],
  fr:[
    'Validation en deux étapes','Configurer l’application d’authentification','Retirer l’application d’authentification','Code d’authentification ou de récupération','Saisissez un code d’authentification ou de récupération.','Vérifiez votre code d’authentification ou de récupération.',
    'Ajoutez un compte dans votre application d’authentification avec cette clé, puis saisissez le code à six chiffres qu’elle génère.','Clé de configuration','Code d’authentification','Activer la validation en deux étapes','Enregistrer les codes de récupération',
    'Conservez ces codes en lieu sûr. Chaque code permet de vous connecter une fois sans votre application d’authentification.','La validation en deux étapes a été désactivée. Reconnectez-vous.','La configuration est indisponible. Contactez le propriétaire du site.','La configuration a expiré. Recommencez.',
    'Gérez la validation en deux étapes depuis une session ouverte dans votre navigateur.','Les droits d’accès ou les paramètres d’invitation ont changé. Actualisez la gestion des utilisateurs.',
  ],
  es:[
    'Verificación en dos pasos','Configurar el autenticador','Quitar el autenticador','Código del autenticador o de recuperación','Introduce un código del autenticador o de recuperación.','Comprueba el código del autenticador o de recuperación.',
    'Añade una cuenta en tu aplicación de autenticación con esta clave de configuración e introduce el código de seis dígitos que genere.','Clave de configuración','Código del autenticador','Activar la verificación en dos pasos','Guardar los códigos de recuperación',
    'Guarda estos códigos en un lugar seguro. Cada código te permite iniciar sesión una vez sin tu autenticador.','Se ha desactivado la verificación en dos pasos. Vuelve a iniciar sesión.','La configuración del autenticador no está disponible. Contacta con el propietario del sitio.','La configuración del autenticador ha caducado. Vuelve a empezar.',
    'Gestiona la verificación en dos pasos desde una sesión iniciada en el navegador.','Han cambiado los permisos de acceso o la configuración de invitaciones. Actualiza la página de gestión de usuarios.',
  ],
  ms:[
    'Pengesahan dua langkah','Sediakan aplikasi pengesah','Alih keluar aplikasi pengesah','Kod pengesah atau kod pemulihan','Masukkan kod pengesah atau kod pemulihan.','Semak kod pengesah atau kod pemulihan anda.',
    'Tambah akaun dalam aplikasi pengesah anda menggunakan kunci persediaan ini, kemudian masukkan kod enam digit yang dijana.','Kunci persediaan','Kod pengesah','Dayakan pengesahan dua langkah','Simpan kod pemulihan anda',
    'Simpan kod ini di tempat yang selamat. Setiap kod boleh digunakan sekali untuk log masuk tanpa aplikasi pengesah anda.','Pengesahan dua langkah telah dialih keluar. Log masuk semula.','Persediaan aplikasi pengesah tidak tersedia. Hubungi pemilik laman anda.','Persediaan aplikasi pengesah telah tamat tempoh. Mulakan semula.',
    'Urus pengesahan dua langkah melalui pelayar yang telah dilog masuk.','Akses akaun atau tetapan jemputan telah berubah. Muat semula halaman pengurusan pengguna.',
  ],
  ja:[
    '2 段階認証','認証アプリを設定','認証アプリを解除','認証コードまたはリカバリーコード','認証コードまたはリカバリーコードを入力してください。','認証コードまたはリカバリーコードを確認してください。',
    'この設定キーを使って認証アプリにアカウントを追加し、表示された6桁のコードを入力してください。','設定キー','認証アプリのコード','2 段階認証を有効にする','リカバリーコードを保存',
    'コードは安全な場所に保管してください。各コードは認証アプリの代わりに1回だけサインインに使用できます。','2 段階認証を解除しました。もう一度サインインしてください。','認証アプリを設定できません。サイトの所有者にお問い合わせください。','認証アプリの設定期限が切れました。もう一度やり直してください。',
    'サインインしたブラウザで2 段階認証を管理してください。','アカウントのアクセス権または招待設定が変更されました。ユーザー管理を再読み込みしてください。',
  ],
  ko:[
    '2단계 인증','인증 앱 설정','인증 앱 제거','인증 코드 또는 복구 코드','인증 코드 또는 복구 코드를 입력하세요.','인증 코드 또는 복구 코드를 확인하세요.',
    '이 설정 키로 인증 앱에 계정을 추가한 다음 앱에 표시된 6자리 코드를 입력하세요.','설정 키','인증 앱 코드','2단계 인증 사용','복구 코드 저장',
    '코드를 안전한 곳에 보관하세요. 각 코드는 인증 앱 대신 로그인할 때 한 번만 사용할 수 있습니다.','2단계 인증이 해제되었습니다. 다시 로그인하세요.','인증 앱을 설정할 수 없습니다. 사이트 소유자에게 문의하세요.','인증 앱 설정 시간이 만료되었습니다. 다시 시작하세요.',
    '로그인한 브라우저에서 2단계 인증을 관리하세요.','계정 접근 권한 또는 초대 설정이 변경되었습니다. 사용자 관리 페이지를 새로 고치세요.',
  ],
  pt:[
    'Verificação em duas etapas','Configurar autenticador','Remover autenticador','Código do autenticador ou de recuperação','Insira um código do autenticador ou de recuperação.','Verifique o código do autenticador ou de recuperação.',
    'Adicione uma conta no seu aplicativo autenticador com esta chave de configuração e insira o código de seis dígitos gerado.','Chave de configuração','Código do autenticador','Ativar a verificação em duas etapas','Salvar seus códigos de recuperação',
    'Guarde estes códigos em um local seguro. Cada código pode substituir o autenticador uma vez ao entrar na conta.','A verificação em duas etapas foi removida. Entre novamente.','A configuração do autenticador está indisponível. Entre em contato com o proprietário do site.','A configuração do autenticador expirou. Comece novamente.',
    'Gerencie a verificação em duas etapas em uma sessão iniciada no navegador.','O acesso à conta ou as configurações de convite mudaram. Atualize a página de gestão de usuários.',
  ],
  ar:[
    'التحقق بخطوتين','إعداد تطبيق المصادقة','إزالة تطبيق المصادقة','رمز المصادقة أو رمز الاسترداد','أدخل رمز المصادقة أو رمز الاسترداد.','تحقّق من رمز المصادقة أو رمز الاسترداد.',
    'أضف حسابًا في تطبيق المصادقة باستخدام مفتاح الإعداد هذا، ثم أدخل الرمز المكوّن من ستة أرقام الذي يعرضه التطبيق.','مفتاح الإعداد','رمز تطبيق المصادقة','تفعيل التحقق بخطوتين','حفظ رموز الاسترداد',
    'احتفظ بهذه الرموز في مكان آمن. يمكنك استخدام كل رمز مرة واحدة بدلًا من تطبيق المصادقة عند تسجيل الدخول.','أُلغي التحقق بخطوتين. سجّل الدخول مجددًا.','إعداد تطبيق المصادقة غير متاح. تواصل مع مالك الموقع.','انتهت مهلة إعداد تطبيق المصادقة. ابدأ من جديد.',
    'أدِر التحقق بخطوتين من متصفح سجّلت الدخول فيه.','تغيّرت صلاحيات الحساب أو إعدادات الدعوة. حدّث صفحة إدارة المستخدمين.',
  ],
  hi:[
    'दो चरणों में सत्यापन','ऑथेंटिकेटर सेट अप करें','ऑथेंटिकेटर हटाएँ','ऑथेंटिकेटर या रिकवरी कोड','ऑथेंटिकेटर या रिकवरी कोड दर्ज करें।','अपना ऑथेंटिकेटर या रिकवरी कोड जाँचें।',
    'इस सेटअप कुंजी से अपने ऑथेंटिकेटर ऐप में खाता जोड़ें, फिर ऐप में दिखाया गया छह अंकों का कोड दर्ज करें।','सेटअप कुंजी','ऑथेंटिकेटर कोड','दो चरणों में सत्यापन चालू करें','अपने रिकवरी कोड सहेजें',
    'इन कोड को सुरक्षित जगह पर रखें। साइन इन करते समय हर कोड को ऑथेंटिकेटर की जगह एक बार इस्तेमाल किया जा सकता है।','दो चरणों में सत्यापन बंद कर दिया गया है। फिर से साइन इन करें।','ऑथेंटिकेटर सेटअप उपलब्ध नहीं है। साइट के स्वामी से संपर्क करें।','ऑथेंटिकेटर सेटअप की समय सीमा समाप्त हो गई है। फिर से शुरू करें।',
    'दो चरणों में सत्यापन प्रबंधित करने के लिए ब्राउज़र में साइन इन करें।','खाते के एक्सेस या आमंत्रण सेटिंग में बदलाव हुआ है। उपयोगकर्ता प्रबंधन पेज रीफ़्रेश करें।',
  ],
};
for(const [code,values] of Object.entries(authenticatorTranslations)){
  Object.assign(dictionaries[code],Object.fromEntries(authenticatorKeys.map((key,index)=>[key,values[index]])));
}

const reporterVerificationKeys = [
  "Email verification",
  "Require email verification for new reporters",
  "Invited reporters receive a single-use link by email to choose their password.",
  "Awaiting email verification",
  "Open the verification email before signing in.",
  "This verification link is invalid or expired. Ask your administrator for a new invitation.",
  "Cancel invitation",
  "You can add this reporter again to send a new invitation.",
  "Pending invitation not found.",
  "Confirm your email address to sign in to this project.",
  "Email verified. Sign in with your new password.",
  "Verification email sent",
  "Choose a valid email verification setting.",
  "Enter a single email address."
];
const reporterVerificationTranslations = {
  "zh-CN":["邮箱验证", "要求新报告者验证邮箱", "受邀报告者会通过邮件收到一次性链接，用于设置自己的密码。", "待验证邮箱", "请先打开验证邮件，再登录。", "验证链接无效或已过期。请联系管理员重新邀请。", "取消邀请", "你可以重新添加此报告者以发送新邀请。", "找不到待处理的邀请。", "请确认邮箱以登录此项目。", "邮箱已验证。请使用新密码登录。", "验证邮件已发送", "请选择有效的邮箱验证设置。", "请输入单个邮箱地址。"],
  "zh-TW":["電子郵件驗證", "要求新回報者驗證電子郵件", "受邀回報者會透過電子郵件收到一次性連結，以設定自己的密碼。", "等待驗證信箱", "請先開啟驗證郵件再登入。", "驗證連結無效或已過期。請管理員重新邀請。", "取消邀請", "你可以重新新增此回報者以寄送新邀請。", "找不到待處理的邀請。", "請確認電子郵件地址以登入此專案。", "信箱已驗證。請使用新密碼登入。", "已寄出驗證郵件", "請選擇有效的電子郵件驗證設定。", "請輸入一個電子郵件地址。"],
  "de":["E-Mail-Bestätigung", "E-Mail-Bestätigung für neue Meldende verlangen", "Eingeladene Meldende erhalten per E-Mail einen einmal verwendbaren Link, um ihr Passwort festzulegen.", "E-Mail-Bestätigung ausstehend", "Öffne vor der Anmeldung die Bestätigungsmail.", "Der Bestätigungslink ist ungültig oder abgelaufen. Bitte die Administration um eine neue Einladung.", "Einladung zurückziehen", "Du kannst diese Person erneut hinzufügen und einladen.", "Keine ausstehende Einladung gefunden.", "Bestätige deine E-Mail-Adresse, um dich bei diesem Projekt anzumelden.", "E-Mail-Adresse bestätigt. Melde dich mit deinem neuen Passwort an.", "Bestätigungsmail gesendet", "Wähle eine gültige Einstellung für die E-Mail-Bestätigung.", "Gib eine einzelne E-Mail-Adresse ein."],
  "fr":["Vérification de l’adresse e-mail", "Exiger la vérification de l’adresse des nouveaux rapporteurs", "Les rapporteurs invités reçoivent par e-mail un lien à usage unique pour choisir leur mot de passe.", "Adresse e-mail à vérifier", "Ouvrez l’e-mail de vérification avant de vous connecter.", "Ce lien est invalide ou a expiré. Demandez une nouvelle invitation à votre administrateur.", "Annuler l’invitation", "Vous pouvez ajouter à nouveau ce rapporteur pour envoyer une nouvelle invitation.", "Invitation en attente introuvable.", "Confirmez votre adresse e-mail pour accéder à ce projet.", "Adresse vérifiée. Connectez-vous avec votre nouveau mot de passe.", "E-mail de vérification envoyé", "Choisissez une option de vérification valide.", "Saisissez une seule adresse e-mail."],
  "es":["Verificación del correo", "Exigir la verificación del correo a los nuevos informantes", "Los informantes invitados reciben por correo un enlace de un solo uso para elegir su contraseña.", "Correo pendiente de verificación", "Abre el correo de verificación antes de iniciar sesión.", "El enlace no es válido o ha caducado. Pide una nueva invitación al administrador.", "Cancelar invitación", "Puedes volver a añadir al informante para enviar una nueva invitación.", "No se encontró la invitación pendiente.", "Confirma tu correo para iniciar sesión en este proyecto.", "Correo verificado. Inicia sesión con tu nueva contraseña.", "Correo de verificación enviado", "Selecciona una opción válida de verificación del correo.", "Introduce una sola dirección de correo."],
  "ms":["Pengesahan e-mel", "Wajibkan pengesahan e-mel untuk pelapor baharu", "Pelapor yang dijemput menerima pautan sekali guna melalui e-mel untuk memilih kata laluan mereka.", "Menunggu pengesahan e-mel", "Buka e-mel pengesahan sebelum log masuk.", "Pautan pengesahan tidak sah atau telah tamat tempoh. Minta jemputan baharu daripada pentadbir.", "Batalkan jemputan", "Anda boleh menambah semula pelapor ini untuk menghantar jemputan baharu.", "Jemputan tertunda tidak ditemui.", "Sahkan alamat e-mel anda untuk log masuk ke projek ini.", "E-mel disahkan. Log masuk dengan kata laluan baharu anda.", "E-mel pengesahan dihantar", "Pilih tetapan pengesahan e-mel yang sah.", "Masukkan satu alamat e-mel sahaja."],
  "ja":["メールアドレスの確認", "新しい報告者にメールアドレスの確認を求める", "招待された報告者には、パスワードを設定するための一度だけ使えるリンクがメールで届きます。", "メール確認待ち", "サインインする前に確認メールを開いてください。", "確認リンクが無効か期限切れです。管理者に再招待を依頼してください。", "招待を取り消す", "この報告者をもう一度追加すると、新しい招待が送信されます。", "保留中の招待が見つかりません。", "メールアドレスを確認して、このプロジェクトにサインインしてください。", "メールアドレスを確認しました。新しいパスワードでサインインしてください。", "確認メールを送信しました", "有効なメール確認設定を選択してください。", "メールアドレスを1件入力してください。"],
  "ko":["이메일 인증", "새 보고자의 이메일 인증 요구", "초대받은 보고자는 비밀번호를 설정할 수 있는 일회용 링크를 이메일로 받습니다.", "이메일 인증 대기 중", "로그인하기 전에 인증 이메일을 여세요.", "인증 링크가 잘못되었거나 만료되었습니다. 관리자에게 새 초대를 요청하세요.", "초대 취소", "이 보고자를 다시 추가하여 새 초대를 보낼 수 있습니다.", "대기 중인 초대를 찾을 수 없습니다.", "이 프로젝트에 로그인하려면 이메일 주소를 인증하세요.", "이메일이 인증되었습니다. 새 비밀번호로 로그인하세요.", "인증 이메일을 보냈습니다", "유효한 이메일 인증 설정을 선택하세요.", "이메일 주소 하나를 입력하세요."],
  "pt":["Verificação do e-mail", "Exigir a verificação do e-mail dos novos relatores", "Os relatores convidados recebem por e-mail uma ligação de utilização única para escolherem a sua palavra-passe.", "A aguardar verificação do e-mail", "Abra o e-mail de verificação antes de iniciar sessão.", "A ligação é inválida ou expirou. Peça um novo convite ao administrador.", "Cancelar convite", "Pode voltar a adicionar este relator para enviar um novo convite.", "Convite pendente não encontrado.", "Confirme o seu endereço de e-mail para iniciar sessão neste projeto.", "E-mail verificado. Inicie sessão com a sua nova palavra-passe.", "E-mail de verificação enviado", "Selecione uma opção de verificação válida.", "Introduza um único endereço de e-mail."],
  "ar":["التحقق من البريد الإلكتروني", "طلب التحقق من البريد الإلكتروني للمبلّغين الجدد", "يتلقى المبلّغون المدعوون رابطًا يُستخدم مرة واحدة عبر البريد الإلكتروني لاختيار كلمة المرور.", "بانتظار التحقق من البريد الإلكتروني", "افتح رسالة التحقق قبل تسجيل الدخول.", "رابط التحقق غير صالح أو منتهي الصلاحية. اطلب دعوة جديدة من المسؤول.", "إلغاء الدعوة", "يمكنك إضافة المبلّغ مجددًا لإرسال دعوة جديدة.", "لم يتم العثور على دعوة معلقة.", "أكّد عنوان بريدك الإلكتروني لتسجيل الدخول إلى هذا المشروع.", "تم التحقق من البريد الإلكتروني. سجّل الدخول بكلمة المرور الجديدة.", "تم إرسال رسالة التحقق", "اختر إعدادًا صالحًا للتحقق من البريد الإلكتروني.", "أدخل عنوان بريد إلكتروني واحدًا."],
  "hi":["ईमेल सत्यापन", "नए रिपोर्टरों के लिए ईमेल सत्यापन आवश्यक करें", "आमंत्रित रिपोर्टरों को अपना पासवर्ड चुनने के लिए ईमेल से एक बार इस्तेमाल होने वाला लिंक मिलता है।", "ईमेल सत्यापन की प्रतीक्षा है", "साइन इन करने से पहले सत्यापन ईमेल खोलें।", "सत्यापन लिंक अमान्य है या उसकी अवधि समाप्त हो गई है। व्यवस्थापक से नया आमंत्रण माँगें।", "आमंत्रण रद्द करें", "नया आमंत्रण भेजने के लिए आप इस रिपोर्टर को दोबारा जोड़ सकते हैं।", "लंबित आमंत्रण नहीं मिला।", "इस प्रोजेक्ट में साइन इन करने के लिए अपने ईमेल पते की पुष्टि करें।", "ईमेल सत्यापित हो गया। अपने नए पासवर्ड से साइन इन करें।", "सत्यापन ईमेल भेजा गया", "ईमेल सत्यापन की मान्य सेटिंग चुनें।", "एक ईमेल पता दर्ज करें।"]
};
for (const [code, values] of Object.entries(reporterVerificationTranslations)) {
  Object.assign(dictionaries[code],Object.fromEntries(reporterVerificationKeys.map((key,index)=>[key,values[index]])));
}

export const sampleIssueKeys = [
  'Checkout button unresponsive on mobile','Password reset email arrives late','Dashboard filters reset after refresh',
  'Incorrect total in exported report','Profile image appears stretched','Date picker overlaps the footer',
  'Search ignores the selected category','Session expires while editing a draft','Unexpected spacing in the order summary',
  'Sorting changes the active page','Saved view name is truncated','Duplicate rows in activity export',
  'Checkout','Authentication','Dashboard','Reporting','User profile','Calendar','Search',
  'During UAT, {issue}. This was observed while testing the {module} module.'
];
const sampleIssueTranslations = {
  'zh-CN':['移动端结账按钮无响应','密码重置邮件延迟送达','刷新后仪表板筛选条件被重置','导出报告中的总计不正确','个人资料图片显示拉伸','日期选择器与页脚重叠','搜索忽略所选类别','编辑草稿时会话过期','订单摘要中的间距异常','排序会更改当前页面','已保存的视图名称被截断','活动导出中出现重复行','结账','身份验证','仪表板','报告','用户资料','日历','搜索','UAT 期间发现了以下问题：{issue}。测试 {module} 模块时观察到了此问题。'],
  'zh-TW':['行動版結帳按鈕無回應','密碼重設郵件延遲送達','重新整理後儀表板篩選條件被重設','匯出報告中的總計不正確','個人資料圖片顯示拉伸','日期選擇器與頁尾重疊','搜尋忽略所選類別','編輯草稿時工作階段過期','訂單摘要中的間距異常','排序會變更目前頁面','已儲存的檢視名稱被截斷','活動匯出中出現重複列','結帳','驗證','儀表板','報表','使用者資料','行事曆','搜尋','UAT 期間發現了以下問題：{issue}。測試 {module} 模組時觀察到了此問題。'],
  de:['Checkout-Schaltfläche reagiert auf Mobilgeräten nicht','E-Mail zum Zurücksetzen des Passworts kommt verspätet an','Dashboard-Filter werden nach dem Aktualisieren zurückgesetzt','Falsche Summe im exportierten Bericht','Profilbild wird verzerrt dargestellt','Datumsauswahl überlappt die Fußzeile','Suche ignoriert die ausgewählte Kategorie','Sitzung läuft beim Bearbeiten eines Entwurfs ab','Unerwartete Abstände in der Bestellübersicht','Sortierung wechselt die aktive Seite','Name der gespeicherten Ansicht wird abgeschnitten','Doppelte Zeilen im Aktivitätsexport','Kasse','Authentifizierung','Dashboard','Berichte','Benutzerprofil','Kalender','Suche','Während des Abnahmetests trat folgendes Problem auf: {issue}. Es wurde beim Testen des Moduls „{module}“ festgestellt.'],
  fr:['Le bouton de paiement ne répond pas sur mobile','L’e-mail de réinitialisation du mot de passe arrive en retard','Les filtres du tableau de bord se réinitialisent après l’actualisation','Total incorrect dans le rapport exporté','L’image de profil est étirée','Le sélecteur de date chevauche le pied de page','La recherche ignore la catégorie sélectionnée','La session expire pendant la modification d’un brouillon','Espacement inattendu dans le récapitulatif de commande','Le tri change la page active','Le nom de la vue enregistrée est tronqué','Lignes en double dans l’export de l’activité','Paiement','Authentification','Tableau de bord','Rapports','Profil utilisateur','Calendrier','Recherche','Pendant la recette, le problème suivant a été constaté : {issue}. Il a été observé lors du test du module {module}.'],
  es:['El botón de pago no responde en dispositivos móviles','El correo para restablecer la contraseña llega tarde','Los filtros del panel se restablecen al actualizar','Total incorrecto en el informe exportado','La imagen de perfil aparece estirada','El selector de fecha se superpone al pie de página','La búsqueda ignora la categoría seleccionada','La sesión caduca al editar un borrador','Espaciado inesperado en el resumen del pedido','La ordenación cambia la página activa','El nombre de la vista guardada aparece truncado','Filas duplicadas en la exportación de actividad','Pago','Autenticación','Panel','Informes','Perfil de usuario','Calendario','Búsqueda','Durante las pruebas de aceptación, se detectó el siguiente problema: {issue}. Se observó al probar el módulo {module}.'],
  ms:['Butang pembayaran tidak bertindak balas pada peranti mudah alih','E-mel tetapan semula kata laluan tiba lewat','Penapis papan pemuka ditetapkan semula selepas muat semula','Jumlah dalam laporan yang dieksport tidak tepat','Imej profil kelihatan diregangkan','Pemilih tarikh bertindih dengan pengaki','Carian mengabaikan kategori yang dipilih','Sesi tamat tempoh semasa mengedit draf','Jarak yang tidak dijangka dalam ringkasan pesanan','Pengisihan menukar halaman aktif','Nama paparan tersimpan dipendekkan','Baris pendua dalam eksport aktiviti','Pembayaran','Pengesahan','Papan pemuka','Pelaporan','Profil pengguna','Kalendar','Carian','Semasa UAT, isu berikut dikesan: {issue}. Isu ini diperhatikan ketika menguji modul {module}.'],
  ja:['モバイルで購入手続きボタンが反応しない','パスワード再設定メールの到着が遅い','更新後にダッシュボードのフィルターがリセットされる','エクスポートしたレポートの合計が正しくない','プロフィール画像が引き伸ばされて表示される','日付選択がフッターに重なる','検索で選択したカテゴリが無視される','下書き編集中にセッションが切れる','注文概要の間隔が不自然','並べ替えると表示中のページが変わる','保存したビュー名が途中で切れる','アクティビティのエクスポートに重複行がある','購入手続き','認証','ダッシュボード','レポート','ユーザープロフィール','カレンダー','検索','UAT中に「{issue}」という問題が発生しました。{module}モジュールのテスト中に確認されました。'],
  ko:['모바일에서 결제 버튼이 응답하지 않음','비밀번호 재설정 이메일이 늦게 도착함','새로 고침 후 대시보드 필터가 초기화됨','내보낸 보고서의 합계가 잘못됨','프로필 이미지가 늘어나 보임','날짜 선택기가 바닥글과 겹침','검색에서 선택한 카테고리가 무시됨','초안을 편집하는 동안 세션이 만료됨','주문 요약의 간격이 비정상적임','정렬하면 현재 페이지가 변경됨','저장된 보기 이름이 잘림','활동 내보내기에 중복 행이 있음','결제','인증','대시보드','보고','사용자 프로필','캘린더','검색','UAT 중 다음 문제가 발생했습니다: {issue}. {module} 모듈을 테스트하는 동안 확인되었습니다.'],
  pt:['O botão de checkout não responde em dispositivos móveis','O e-mail de reposição da palavra-passe chega atrasado','Os filtros do painel são repostos após atualizar','Total incorreto no relatório exportado','A imagem de perfil aparece esticada','O seletor de data sobrepõe-se ao rodapé','A pesquisa ignora a categoria selecionada','A sessão expira durante a edição de um rascunho','Espaçamento inesperado no resumo da encomenda','A ordenação altera a página ativa','O nome da vista guardada aparece truncado','Linhas duplicadas na exportação de atividade','Finalização da compra','Autenticação','Painel','Relatórios','Perfil do utilizador','Calendário','Pesquisa','Durante o teste de aceitação, foi detetado o seguinte problema: {issue}. Foi observado ao testar o módulo {module}.'],
  ar:['زر إتمام الشراء لا يستجيب على الهاتف المحمول','تصل رسالة إعادة تعيين كلمة المرور متأخرة','تُعاد تهيئة عوامل تصفية لوحة المعلومات بعد التحديث','الإجمالي غير صحيح في التقرير المُصدَّر','تظهر صورة الملف الشخصي ممدودة','يتداخل منتقي التاريخ مع التذييل','يتجاهل البحث الفئة المحددة','تنتهي الجلسة أثناء تعديل مسودة','تباعد غير متوقع في ملخص الطلب','يغيّر الفرز الصفحة النشطة','يظهر اسم العرض المحفوظ مبتورًا','صفوف مكررة في تصدير النشاط','إتمام الشراء','المصادقة','لوحة المعلومات','التقارير','الملف الشخصي للمستخدم','التقويم','البحث','أثناء اختبار القبول، ظهرت المشكلة التالية: {issue}. لوحظت أثناء اختبار وحدة {module}.'],
  hi:['मोबाइल पर चेकआउट बटन प्रतिक्रिया नहीं देता','पासवर्ड रीसेट ईमेल देर से आता है','रीफ़्रेश करने के बाद डैशबोर्ड फ़िल्टर रीसेट हो जाते हैं','निर्यात की गई रिपोर्ट में कुल योग गलत है','प्रोफ़ाइल चित्र खिंचा हुआ दिखाई देता है','तारीख चयनकर्ता फ़ुटर पर आ जाता है','खोज चुनी गई श्रेणी को अनदेखा करती है','ड्राफ़्ट संपादित करते समय सत्र समाप्त हो जाता है','ऑर्डर सारांश में अनपेक्षित अंतर','क्रम बदलने पर सक्रिय पृष्ठ बदल जाता है','सहेजे गए दृश्य का नाम कट जाता है','गतिविधि निर्यात में डुप्लिकेट पंक्तियाँ','चेकआउट','प्रमाणीकरण','डैशबोर्ड','रिपोर्टिंग','उपयोगकर्ता प्रोफ़ाइल','कैलेंडर','खोज','UAT के दौरान यह समस्या मिली: {issue}। {module} मॉड्यूल का परीक्षण करते समय इसे देखा गया।']
};
for (const [code, values] of Object.entries(sampleIssueTranslations)) {
  if (values.length !== sampleIssueKeys.length) throw Error('Incomplete sample issue translations for '+code);
  Object.assign(dictionaries[code], Object.fromEntries(sampleIssueKeys.map((key,index)=>[key,values[index]])));
}

export const issueDeletionKeys = [
  'Delete {title}? It is closed with an automatic comment saying it does not need a fix because it was deleted by {actor}. Its history and attachments are kept, and the activity history records who deleted it.'
];
const issueDeletionTranslations = {
  'zh-CN':['删除 {title}？该问题将被关闭，并自动添加评论，说明该问题因被 {actor} 删除而无需修复。其历史记录和附件会保留，活动历史也会记录删除者。'],
  'zh-TW':['刪除 {title}？此問題將關閉，並自動新增留言，說明此問題因被 {actor} 刪除而無需修正。其歷史記錄與附件會保留，活動記錄也會記下刪除者。'],
  de:['{title} löschen? Das Issue wird mit einem automatischen Kommentar geschlossen, dass es nicht behoben werden muss, da es von {actor} gelöscht wurde. Verlauf und Anhänge bleiben erhalten, und der Aktivitätsverlauf erfasst, wer es gelöscht hat.'],
  fr:['Supprimer {title} ? Le problème sera fermé avec un commentaire automatique indiquant qu’il ne nécessite pas de correction, car il a été supprimé par {actor}. Son historique et ses pièces jointes sont conservés, et l’historique d’activité enregistre qui l’a supprimé.'],
  es:['¿Eliminar {title}? La incidencia se cerrará con un comentario automático que indica que no necesita corrección porque {actor} la eliminó. Se conservan su historial y sus adjuntos, y el historial de actividad registra quién la eliminó.'],
  ms:['Padam {title}? Isu akan ditutup dengan ulasan automatik yang menyatakan bahawa isu itu tidak perlu dibaiki kerana telah dipadamkan oleh {actor}. Sejarah dan lampirannya dikekalkan, dan sejarah aktiviti merekodkan orang yang memadamkannya.'],
  ja:['{title} を削除しますか？この課題は、{actor} によって削除されたため修正不要であることを示す自動コメントとともにクローズされます。履歴と添付ファイルは保持され、アクティビティ履歴に削除者が記録されます。'],
  ko:['{title} 이슈를 삭제할까요? 이 이슈는 {actor} 님이 삭제하여 수정할 필요가 없다는 자동 댓글과 함께 닫힙니다. 기록과 첨부 파일은 유지되며 활동 기록에 삭제한 사람이 남습니다.'],
  pt:['Eliminar {title}? O problema será fechado com um comentário automático a indicar que não precisa de correção porque foi eliminado por {actor}. O histórico e os anexos são mantidos, e o histórico de atividade regista quem o eliminou.'],
  ar:['هل تريد حذف {title}؟ ستُغلق المشكلة مع تعليق تلقائي يفيد بأنها لا تحتاج إلى إصلاح لأنها حُذفت بواسطة {actor}. سيُحتفظ بسجلها ومرفقاتها، وسيسجل سجل النشاط من حذفها.'],
  hi:['{title} हटाएँ? समस्या को एक स्वचालित टिप्पणी के साथ बंद किया जाएगा कि इसे सुधार की आवश्यकता नहीं है क्योंकि इसे {actor} ने हटाया है। इसका इतिहास और अटैचमेंट रखे जाते हैं, और गतिविधि इतिहास दर्ज करता है कि इसे किसने हटाया।']
};
for (const [code, values] of Object.entries(issueDeletionTranslations)) {
  Object.assign(dictionaries[code], Object.fromEntries(issueDeletionKeys.map((key,index)=>[key,values[index]])));
}

const assignmentKeys = [
  'Project settings','Assignment roles','Project member','Choose a member','Custom roles (one per line)',
  'Save roles','Assignment roles saved',...assignmentRoleChoices,
];
const assignmentTranslations = {
  'zh-CN':['项目设置','分派角色','项目成员','选择成员','自定义角色（每行一个）','保存角色','已保存分派角色','测试人员','开发人员','PM（项目经理）','BA（业务分析师）','PD（项目总监）','后端开发人员','Web 开发人员','iOS 开发人员','Android 开发人员','移动开发人员'],
  'zh-TW':['專案設定','指派角色','專案成員','選擇成員','自訂角色（每行一個）','儲存角色','已儲存指派角色','測試人員','開發人員','PM（專案經理）','BA（商業分析師）','PD（專案總監）','後端開發人員','Web 開發人員','iOS 開發人員','Android 開發人員','行動應用程式開發人員'],
  de:['Projekteinstellungen','Aufgabenrollen','Projektmitglied','Mitglied auswählen','Eigene Rollen (eine pro Zeile)','Rollen speichern','Aufgabenrollen gespeichert','Tester','Entwickler','PM (Projektmanager)','BA (Business-Analyst)','PD (Projektdirektor)','Backend-Entwickler','Webentwickler','iOS-Entwickler','Android-Entwickler','Mobile-Entwickler'],
  fr:['Paramètres du projet','Rôles d’attribution','Membre du projet','Choisir un membre','Rôles personnalisés (un par ligne)','Enregistrer les rôles','Rôles enregistrés','Testeur','Développeur','PM (chef de projet)','BA (analyste métier)','PD (directeur de projet)','Développeur back-end','Développeur web','Développeur iOS','Développeur Android','Développeur mobile'],
  es:['Configuración del proyecto','Roles de asignación','Miembro del proyecto','Elegir un miembro','Roles personalizados (uno por línea)','Guardar roles','Roles guardados','Responsable de pruebas','Desarrollador','PM (gestor del proyecto)','BA (analista de negocio)','PD (director del proyecto)','Desarrollador de backend','Desarrollador web','Desarrollador iOS','Desarrollador Android','Desarrollador móvil'],
  ms:['Tetapan projek','Peranan tugasan','Ahli projek','Pilih ahli','Peranan tersuai (satu setiap baris)','Simpan peranan','Peranan tugasan disimpan','Penguji','Pembangun','PM (pengurus projek)','BA (penganalisis perniagaan)','PD (pengarah projek)','Pembangun bahagian belakang','Pembangun web','Pembangun iOS','Pembangun Android','Pembangun mudah alih'],
  ja:['プロジェクト設定','担当ロール','プロジェクトメンバー','メンバーを選択','カスタムロール（1行に1件）','ロールを保存','担当ロールを保存しました','テスター','開発者','PM（プロジェクトマネージャー）','BA（ビジネスアナリスト）','PD（プロジェクトディレクター）','バックエンド開発者','Web開発者','iOS開発者','Android開発者','モバイル開発者'],
  ko:['프로젝트 설정','배정 역할','프로젝트 구성원','구성원 선택','사용자 지정 역할 (줄당 하나)','역할 저장','배정 역할을 저장했습니다','테스터','개발자','PM (프로젝트 관리자)','BA (비즈니스 분석가)','PD (프로젝트 총괄)','백엔드 개발자','웹 개발자','iOS 개발자','Android 개발자','모바일 개발자'],
  pt:['Configurações do projeto','Funções de atribuição','Membro do projeto','Escolha um membro','Funções personalizadas (uma por linha)','Salvar funções','Funções salvas','Testador','Desenvolvedor','PM (gerente de projeto)','BA (analista de negócios)','PD (diretor de projeto)','Desenvolvedor de back-end','Desenvolvedor web','Desenvolvedor iOS','Desenvolvedor Android','Desenvolvedor mobile'],
  ar:['إعدادات المشروع','أدوار الإسناد','عضو المشروع','اختر عضوًا','أدوار مخصصة (دور في كل سطر)','حفظ الأدوار','تم حفظ أدوار الإسناد','مختبِر','مطوّر','PM (مدير المشروع)','BA (محلل أعمال)','PD (المدير المشرف على المشروع)','مطوّر الواجهات الخلفية','مطوّر ويب','مطوّر iOS','مطوّر Android','مطوّر تطبيقات الجوال'],
  hi:['प्रोजेक्ट सेटिंग','असाइनमेंट भूमिकाएँ','प्रोजेक्ट सदस्य','सदस्य चुनें','कस्टम भूमिकाएँ (प्रति पंक्ति एक)','भूमिकाएँ सहेजें','असाइनमेंट भूमिकाएँ सहेजी गईं','परीक्षक','डेवलपर','PM (प्रोजेक्ट मैनेजर)','BA (व्यवसाय विश्लेषक)','PD (प्रोजेक्ट निदेशक)','बैकएंड डेवलपर','वेब डेवलपर','iOS डेवलपर','Android डेवलपर','मोबाइल डेवलपर'],
};
for (const [code, values] of Object.entries(assignmentTranslations)) {
  Object.assign(dictionaries[code], Object.fromEntries(assignmentKeys.map((key,index)=>[key,values[index]])));
}

const workAreaKeys = ["Site preparation","Structural work","Electrical","Plumbing","Inspections","Fit-out","Inventory","Point of sale","Staffing","Signage","Registration","Banking","Legal","Hiring","Office setup","Facility layout","Utilities","Equipment installation","Safety","Commissioning","Venue","Program","Catering","Audio and lighting","Repairs","Cleaning","HVAC","Access control","Preventive maintenance","Receiving","Warehousing","Packing","Dispatch","Delivery"];
const workAreaTranslations = {
  'zh-CN':["场地准备","结构工程","电气工程","给排水工程","检查验收","装修","库存","收银","人员配置","标识标牌","登记","银行事务","法务","招聘","办公室筹备","厂区布局","公用设施","设备安装","安全","调试投产","场地","活动流程","餐饮","音响和灯光","维修","清洁","暖通空调","门禁管理","预防性维护","收货","仓储","包装","发货","配送"],
  'zh-TW':["場地準備","結構工程","電氣工程","給排水工程","檢查驗收","裝修","庫存","收銀","人力配置","標示牌","登記","銀行業務","法務","招募","辦公室籌備","廠區配置","公用設施","設備安裝","安全","試運轉","場地","活動流程","餐飲","音響與燈光","維修","清潔","暖通空調","門禁管理","預防性維護","收貨","倉儲","包裝","出貨","配送"],
  'de':["Baustellenvorbereitung","Rohbau","Elektroinstallation","Sanitärinstallation","Bauabnahmen","Innenausbau","Warenbestand","Kasse","Personalplanung","Beschilderung","Registrierung","Bankgeschäfte","Rechtsfragen","Personalbeschaffung","Büroeinrichtung","Anlagenlayout","Versorgungsanlagen","Geräteinstallation","Sicherheit","Inbetriebnahme","Veranstaltungsort","Programm","Verpflegung","Ton und Beleuchtung","Reparaturen","Reinigung","Heizung, Lüftung und Klimatechnik","Zutrittskontrolle","Vorbeugende Wartung","Wareneingang","Lagerhaltung","Verpackung","Versand","Zustellung"],
  'fr':["Préparation du chantier","Gros œuvre","Électricité","Plomberie","Inspections","Aménagement intérieur","Stocks","Point de vente","Gestion des effectifs","Signalétique","Inscription","Opérations bancaires","Affaires juridiques","Recrutement","Installation des bureaux","Agencement du site","Réseaux de distribution","Installation des équipements","Sécurité","Mise en service","Lieu de l’événement","Programme","Restauration","Sonorisation et éclairage","Réparations","Nettoyage","Chauffage, ventilation et climatisation","Contrôle d’accès","Maintenance préventive","Réception des marchandises","Entreposage","Emballage","Expédition","Livraison"],
  'es':["Preparación del terreno","Obra estructural","Instalación eléctrica","Fontanería","Inspecciones","Acondicionamiento del local","Inventario","Punto de venta","Dotación de personal","Señalización","Registro","Gestiones bancarias","Asuntos legales","Contratación","Instalación de la oficina","Distribución de la planta","Servicios básicos","Instalación de equipos","Seguridad","Puesta en marcha","Sede del evento","Programa","Servicio de comidas","Sonido e iluminación","Reparaciones","Limpieza","Climatización y ventilación","Control de acceso","Mantenimiento preventivo","Recepción de mercancías","Almacenamiento","Embalaje","Despacho","Entrega"],
  'ms':["Penyediaan tapak","Kerja struktur","Kerja elektrik","Kerja paip","Pemeriksaan","Kelengkapan dalaman","Inventori","Tempat jualan","Penempatan kakitangan","Papan tanda","Pendaftaran","Perbankan","Hal ehwal undang-undang","Pengambilan pekerja","Penyediaan pejabat","Susun atur kemudahan","Utiliti","Pemasangan peralatan","Keselamatan","Pentauliahan","Lokasi acara","Atur cara","Katering","Audio dan pencahayaan","Pembaikan","Pembersihan","Pemanasan, pengudaraan dan penyaman udara","Kawalan akses","Penyelenggaraan pencegahan","Penerimaan barang","Pergudangan","Pembungkusan","Penghantaran keluar","Penyerahan barang"],
  'ja':["敷地整備","躯体工事","電気工事","給排水工事","検査","内装工事","在庫管理","販売時点管理","人員配置","看板・案内表示","登録","銀行手続き","法務","採用","オフィスの準備","施設レイアウト","用役設備","設備の設置","安全管理","試運転","会場","プログラム","飲食の手配","音響・照明","修繕","清掃","空調・換気","入退室管理","予防保全","入荷","保管","梱包","出荷","配送"],
  'ko':["부지 준비","골조 공사","전기 공사","배관 공사","검사","실내 공사","재고 관리","판매 시점 관리","인력 배치","안내 표지","등록","은행 업무","법무","채용","사무실 준비","시설 배치","기반 설비","장비 설치","안전","시운전","행사장","행사 프로그램","식음료 제공","음향 및 조명","수리","청소","냉난방 및 환기","출입 통제","예방 정비","입고","보관","포장","출고","배송"],
  'pt':["Preparação do terreno","Obras estruturais","Instalações elétricas","Instalações hidráulicas","Inspeções","Acabamento da loja","Estoque","Ponto de venda","Alocação de pessoal","Sinalização","Registro","Serviços bancários","Assuntos jurídicos","Contratação","Montagem do escritório","Layout das instalações","Serviços de utilidade pública","Instalação de equipamentos","Segurança","Comissionamento","Local do evento","Programação","Serviço de alimentação","Som e iluminação","Reparos","Limpeza","Aquecimento, ventilação e ar-condicionado","Controle de acesso","Manutenção preventiva","Recebimento","Armazenagem","Embalagem","Expedição","Entrega"],
  'ar':["تجهيز الموقع","الأعمال الإنشائية","الأعمال الكهربائية","أعمال السباكة","أعمال التفتيش","التجهيز الداخلي","المخزون","نقطة البيع","توزيع الموظفين","اللافتات","التسجيل","المعاملات المصرفية","الشؤون القانونية","التوظيف","تجهيز المكتب","تخطيط المنشأة","المرافق الخدمية","تركيب المعدات","السلامة","التشغيل التجريبي","مكان الفعالية","برنامج الفعالية","خدمات الطعام","الصوت والإضاءة","الإصلاحات","التنظيف","التدفئة والتهوية والتكييف","التحكم في الدخول","الصيانة الوقائية","استلام البضائع","التخزين","التعبئة والتغليف","إرسال الشحنات","التسليم"],
  'hi':["निर्माण स्थल की तैयारी","संरचनात्मक कार्य","बिजली का काम","प्लंबिंग","निरीक्षण","आंतरिक सज्जा","मालसूची","बिक्री केंद्र","कर्मचारी तैनाती","संकेत-पट्ट","पंजीकरण","बैंकिंग","कानूनी कार्य","भर्ती","कार्यालय की स्थापना","संयंत्र का विन्यास","बुनियादी सेवाएँ","उपकरण स्थापना","सुरक्षा","परीक्षण और चालू करना","आयोजन स्थल","कार्यक्रम की रूपरेखा","खानपान","ध्वनि और प्रकाश व्यवस्था","मरम्मत","सफाई","तापन, वेंटिलेशन और वातानुकूलन","प्रवेश नियंत्रण","निवारक रखरखाव","माल की प्राप्ति","भंडारण","पैकिंग","माल की रवानगी","वितरण"],
};
for (const [code, values] of Object.entries(workAreaTranslations)) {
  Object.assign(dictionaries[code], Object.fromEntries(workAreaKeys.map((key,index)=>[key,values[index]])));
}

const projectAreaKeys = ["Project type","Custom project type","Project type and work areas","Work areas (one per line)","General and Other are always available.","Use template areas","Save work areas","Work areas saved","Sign-in link","Work area","Custom work area","Use AI to analyze the issue and select its work area and priority...","Work area and priority updated.","Software engineering","Construction","Store opening","Company setup","Factory setup","Event planning","Facilities maintenance","Logistics and distribution","Your team sees this name in the tracker.","The code appears in sign-in links and issue numbers. Use lowercase letters, digits or hyphens.","All work areas","Filter by work area"];
const projectAreaTranslations = {
  'zh-CN':["项目类型","自定义项目类型","项目类型和工作领域","工作领域（每行一个）","始终可以选择“常规”和“其他”。","使用模板工作领域","保存工作领域","工作领域已保存","登录链接","工作领域","自定义工作领域","使用AI分析并选择领域和优先级等...","工作领域和优先级已更新。","软件工程","建筑工程","店铺开业","公司筹建","工厂筹建","活动策划","设施维护","物流配送","你的团队将在跟踪器中看到此名称。","此代码会显示在登录链接和问题编号中。请使用小写字母、数字或连字符。","所有工作领域","按工作领域筛选"],
  'zh-TW':["專案類型","自訂專案類型","專案類型與工作領域","工作領域（每行一個）","一律可選擇「一般」和「其他」。","套用範本工作領域","儲存工作領域","已儲存工作領域","登入連結","工作領域","自訂工作領域","使用 AI 分析並選擇領域和優先順序等...","已更新工作領域和優先順序。","軟體工程","營建工程","店面開幕","公司籌設","工廠籌設","活動規劃","設施維護","物流配送","團隊將在追蹤器中看到此名稱。","此代碼會顯示在登入連結和問題編號中。請使用小寫字母、數字或連字號。","所有工作領域","依工作領域篩選"],
  'de':["Projekttyp","Eigener Projekttyp","Projekttyp und Arbeitsbereiche","Arbeitsbereiche (einer pro Zeile)","Allgemein und Sonstiges sind immer verfügbar.","Vorlagenbereiche übernehmen","Arbeitsbereiche speichern","Arbeitsbereiche gespeichert","Anmeldelink","Arbeitsbereich","Eigener Arbeitsbereich","Mit KI analysieren und Arbeitsbereich und Priorität auswählen…","Arbeitsbereich und Priorität aktualisiert.","Softwareentwicklung","Bauprojekt","Ladeneröffnung","Unternehmensgründung","Fabrikaufbau","Veranstaltungsplanung","Gebäudewartung","Logistik und Vertrieb","Ihr Team sieht diesen Namen im Tracker.","Der Code erscheint in Anmeldelinks und Vorgangsnummern. Verwenden Sie Kleinbuchstaben, Ziffern oder Bindestriche.","Alle Arbeitsbereiche","Nach Arbeitsbereich filtern"],
  'fr':["Type de projet","Type de projet personnalisé","Type de projet et domaines","Domaines (un par ligne)","Général et Autre sont toujours disponibles.","Utiliser les domaines du modèle","Enregistrer les domaines","Domaines enregistrés","Lien de connexion","Domaine","Domaine personnalisé","Analyser avec l’IA et sélectionner le domaine et la priorité…","Domaine et priorité mis à jour.","Génie logiciel","Construction","Ouverture de magasin","Création d’entreprise","Installation d’usine","Organisation d’événements","Maintenance des installations","Logistique et distribution","Votre équipe voit ce nom dans l’outil de suivi.","Le code figure dans les liens de connexion et les numéros des tickets. Utilisez des minuscules, des chiffres ou des traits d’union.","Tous les domaines","Filtrer par domaine"],
  'es':["Tipo de proyecto","Tipo de proyecto personalizado","Tipo de proyecto y áreas de trabajo","Áreas de trabajo (una por línea)","General y Otro siempre están disponibles.","Usar áreas de la plantilla","Guardar áreas","Áreas guardadas","Enlace de acceso","Área de trabajo","Área personalizada","Analizar con IA y seleccionar el área de trabajo y la prioridad…","Área y prioridad actualizadas.","Ingeniería de software","Construcción","Apertura de tienda","Creación de empresa","Instalación de fábrica","Planificación de eventos","Mantenimiento de instalaciones","Logística y distribución","Tu equipo verá este nombre en el gestor de incidencias.","El código aparece en los enlaces de acceso y en los números de incidencia. Usa minúsculas, dígitos o guiones.","Todas las áreas de trabajo","Filtrar por área de trabajo"],
  'ms':["Jenis projek","Jenis projek tersuai","Jenis projek dan bidang kerja","Bidang kerja (satu setiap baris)","Umum dan Lain-lain sentiasa tersedia.","Gunakan bidang templat","Simpan bidang kerja","Bidang kerja disimpan","Pautan log masuk","Bidang kerja","Bidang kerja tersuai","Gunakan AI untuk menganalisis isu dan memilih bidang kerja serta keutamaan…","Bidang kerja dan keutamaan dikemas kini.","Kejuruteraan perisian","Pembinaan","Pembukaan kedai","Penubuhan syarikat","Penubuhan kilang","Perancangan acara","Penyelenggaraan kemudahan","Logistik dan pengedaran","Pasukan anda akan melihat nama ini dalam penjejak.","Kod muncul dalam pautan log masuk dan nombor isu. Gunakan huruf kecil, digit atau sempang.","Semua bidang kerja","Tapis mengikut bidang kerja"],
  'ja':["プロジェクトの種類","独自のプロジェクトの種類","プロジェクトの種類と作業分野","作業分野（1行に1件）","「一般」と「その他」は常に選択できます。","テンプレートの分野を使用","作業分野を保存","作業分野を保存しました","ログインリンク","作業分野","独自の作業分野","AIで分析して作業分野と優先度を選択…","作業分野と優先度を更新しました。","ソフトウェア開発","建設","店舗開業","会社設立","工場設立","イベント企画","施設保守","物流・配送","この名前はチームのトラッカーに表示されます。","コードはログインリンクと課題番号に使用されます。半角の英小文字、数字、ハイフンを使用してください。","すべての作業分野","作業分野で絞り込み"],
  'ko':["프로젝트 유형","사용자 지정 프로젝트 유형","프로젝트 유형 및 업무 분야","업무 분야 (줄당 하나)","일반과 기타는 항상 선택할 수 있습니다.","템플릿 분야 사용","업무 분야 저장","업무 분야를 저장했습니다","로그인 링크","업무 분야","사용자 지정 업무 분야","AI로 분석하여 업무 분야와 우선순위 선택…","업무 분야와 우선순위를 업데이트했습니다.","소프트웨어 개발","건설","매장 개점","회사 설립","공장 설립","행사 기획","시설 유지보수","물류 및 유통","팀원들에게 표시되는 프로젝트 이름입니다.","코드는 로그인 링크와 이슈 번호에 사용됩니다. 영문 소문자, 숫자 또는 하이픈을 사용하세요.","모든 업무 분야","업무 분야로 필터링"],
  'pt':["Tipo de projeto","Tipo de projeto personalizado","Tipo de projeto e áreas de trabalho","Áreas de trabalho (uma por linha)","Geral e Outro estão sempre disponíveis.","Usar áreas do modelo","Salvar áreas","Áreas salvas","Link de acesso","Área de trabalho","Área personalizada","Analisar com IA e selecionar a área de trabalho e a prioridade…","Área e prioridade atualizadas.","Engenharia de software","Construção","Abertura de loja","Criação de empresa","Instalação de fábrica","Planejamento de eventos","Manutenção de instalações","Logística e distribuição","Sua equipe verá este nome no rastreador.","O código aparece nos links de acesso e nos números de ocorrência. Use letras minúsculas, dígitos ou hífens.","Todas as áreas de trabalho","Filtrar por área de trabalho"],
  'ar':["نوع المشروع","نوع مشروع مخصص","نوع المشروع ومجالات العمل","مجالات العمل (مجال في كل سطر)","يتوفر الخياران عام وأخرى دائمًا.","استخدام مجالات القالب","حفظ مجالات العمل","تم حفظ مجالات العمل","رابط تسجيل الدخول","مجال العمل","مجال عمل مخصص","تحليل المشكلة بالذكاء الاصطناعي واختيار مجال العمل والأولوية…","تم تحديث مجال العمل والأولوية.","هندسة البرمجيات","البناء","افتتاح متجر","تأسيس شركة","إنشاء مصنع","تخطيط الفعاليات","صيانة المرافق","الخدمات اللوجستية والتوزيع","يرى فريقك هذا الاسم في أداة التتبع.","يظهر الرمز في روابط تسجيل الدخول وأرقام المشكلات. استخدم الأحرف اللاتينية الصغيرة والأرقام والشرطات.","كل مجالات العمل","التصفية حسب مجال العمل"],
  'hi':["प्रोजेक्ट प्रकार","कस्टम प्रोजेक्ट प्रकार","प्रोजेक्ट प्रकार और कार्य क्षेत्र","कार्य क्षेत्र (प्रति पंक्ति एक)","सामान्य और अन्य हमेशा उपलब्ध हैं।","टेम्पलेट के क्षेत्र इस्तेमाल करें","कार्य क्षेत्र सहेजें","कार्य क्षेत्र सहेजे गए","साइन-इन लिंक","कार्य क्षेत्र","कस्टम कार्य क्षेत्र","AI से समस्या का विश्लेषण करके कार्य क्षेत्र और प्राथमिकता चुनें…","कार्य क्षेत्र और प्राथमिकता अपडेट किए गए।","सॉफ़्टवेयर इंजीनियरिंग","निर्माण","स्टोर खोलना","कंपनी स्थापना","कारखाना स्थापना","कार्यक्रम नियोजन","सुविधाओं का रखरखाव","लॉजिस्टिक्स और वितरण","आपकी टीम को ट्रैकर में यह नाम दिखेगा।","यह कोड साइन-इन लिंक और समस्या क्रमांक में दिखता है। छोटे अंग्रेज़ी अक्षर, अंक या हाइफ़न इस्तेमाल करें।","सभी कार्य क्षेत्र","कार्य क्षेत्र के अनुसार फ़िल्टर करें"],
};
for (const [code, values] of Object.entries(projectAreaTranslations)) {
  Object.assign(dictionaries[code], Object.fromEntries(projectAreaKeys.map((key,index)=>[key,values[index]])));
}

const sampleReviewKeys = [
  'Explore example reviews of fictional issues. Try a sample scenario to add a review in this tab.',
  'Review log',
  'Project context',
  'Project health',
  'Progress',
  'Recommended actions',
  '{count} issues',
  'Sample team',
  'Sample visitor',
  'Retail checkout launch',
  'Account access rollout',
  'Reporting release',
  'Before this milestone, review the active issues in {area} ({count}).',
  '{resolved} of {total} reported issues were fixed or closed at the time of this review. {active} remained open or in progress.',
  'Retest the checkout button on the affected mobile browsers before opening the launch to more customers.',
  'Test delayed password resets and session expiry together. Confirm that a returning customer can complete sign-in.',
  'Compare an exported report with its source records. Check duplicate rows and totals before releasing the reporting update.',
  'Generate sample review',
  'Project scenario',
  'This demo uses example recommendations and fictional issues. It does not call the AI service.',
  'Sample review saved.',
  'Include issue list and saved AI project reviews',
  'Formatted workbook with separate worksheets.',
  'A ZIP archive with one CSV file per table.',
  'Preparing your report…',
  'Download started.',
  'The report is unavailable. Please try again shortly.',
];
const sampleReviewTranslations = {
  'zh-CN': [
    '查看虚构问题的示例评估。选择一个项目场景，即可在当前标签页添加评估。',
    '评估日志',
    '项目背景',
    '项目健康状况',
    '项目进展',
    '建议措施',
    '{count} 个问题',
    '示例团队',
    '示例访客',
    '零售结账功能上线',
    '账户访问功能分批上线',
    '报表功能发布',
    '在到达此里程碑前，请检查“{area}”中仍需处理的 {count} 个问题。',
    '截至本次评估，已报告的 {total} 个问题中，{resolved} 个已修复或关闭，{active} 个仍待处理或正在处理中。',
    '在向更多客户开放结账功能前，请在受影响的移动浏览器中重新测试结账按钮。',
    '结合密码重置延迟和会话过期两种情况进行测试，确认老客户能够顺利登录。',
    '将导出的报表与源记录进行比对。在发布报表更新前，检查是否有重复行，并核对汇总数值。',
    '生成示例评估',
    '项目场景',
    '此演示使用示例建议和虚构问题，无需调用 AI 服务。',
    '示例评估已保存。',
    '包含问题列表和已保存的 AI 项目评估',
    '带有多个独立工作表的格式化工作簿。',
    'ZIP 压缩包，每个表格一个 CSV 文件。',
    '正在准备报表…',
    '下载已开始。',
    '报表暂时不可用，请稍后重试。',
  ],
  'zh-TW': [
    '查看虛構問題的範例評估。選擇一個專案情境，即可在目前的分頁新增評估。',
    '評估紀錄',
    '專案背景',
    '專案健康狀況',
    '專案進度',
    '建議措施',
    '{count} 個問題',
    '範例團隊',
    '範例訪客',
    '零售結帳功能上線',
    '帳戶存取功能分批上線',
    '報表功能發佈',
    '在達到此里程碑前，請檢查「{area}」中仍需處理的 {count} 個問題。',
    '截至本次評估，已回報的 {total} 個問題中，{resolved} 個已修正或關閉，{active} 個仍待處理或處理中。',
    '向更多客戶開放結帳功能前，請在受影響的行動瀏覽器中重新測試結帳按鈕。',
    '一併測試密碼重設延遲及工作階段逾時的情況，確認回訪客戶能順利登入。',
    '將匯出的報表與來源紀錄比對。發佈報表更新前，請檢查是否有重複列，並核對總計。',
    '產生範例評估',
    '專案情境',
    '此示範使用範例建議和虛構問題，無需呼叫 AI 服務。',
    '已儲存範例評估。',
    '包含問題清單和已儲存的 AI 專案評估',
    '含多張獨立工作表的格式化活頁簿。',
    'ZIP 壓縮檔，每個表格一個 CSV 檔案。',
    '正在準備報表…',
    '已開始下載。',
    '報表暫時無法使用，請稍後再試。',
  ],
  'de': [
    'Sieh dir Beispielbewertungen zu fiktiven Tickets an. Wähle ein Szenario, um in diesem Tab eine Bewertung hinzuzufügen.',
    'Bewertungsverlauf',
    'Projektkontext',
    'Projektzustand',
    'Fortschritt',
    'Empfohlene Maßnahmen',
    '{count} Tickets',
    'Beispielteam',
    'Beispielgast',
    'Start des Bezahlvorgangs im Einzelhandel',
    'Einführung des Kontozugriffs',
    'Veröffentlichung der Berichtsfunktion',
    'Prüfe vor diesem Meilenstein die aktiven Tickets im Bereich „{area}“ ({count}).',
    'Zum Zeitpunkt der Bewertung waren {resolved} von {total} gemeldeten Tickets behoben oder geschlossen. Noch offen oder in Bearbeitung waren {active}.',
    'Teste die Schaltfläche zum Bezahlen erneut in den betroffenen mobilen Browsern, bevor weitere Kunden die Funktion nutzen können.',
    'Teste verzögerte Passwortzurücksetzungen zusammen mit ablaufenden Sitzungen. Prüfe, ob sich ein wiederkehrender Kunde anmelden kann.',
    'Vergleiche einen exportierten Bericht mit den Quelldaten. Prüfe vor der Veröffentlichung des Updates doppelte Zeilen und Summen.',
    'Beispielbewertung erstellen',
    'Projektszenario',
    'Diese Demo verwendet Beispielempfehlungen und fiktive Tickets. Der KI-Dienst wird dabei nicht aufgerufen.',
    'Beispielbewertung gespeichert.',
    'Ticketliste und gespeicherte KI-Projektbewertungen einschließen',
    'Formatierte Arbeitsmappe mit separaten Tabellenblättern.',
    'ZIP-Archiv mit einer CSV-Datei pro Tabelle.',
    'Bericht wird vorbereitet…',
    'Download gestartet.',
    'Der Bericht ist derzeit nicht verfügbar. Versuche es gleich noch einmal.',
  ],
  'fr': [
    'Consultez des évaluations portant sur des problèmes fictifs. Choisissez un scénario pour ajouter une évaluation dans cet onglet.',
    'Historique des évaluations',
    'Contexte du projet',
    'État du projet',
    'Avancement',
    'Actions recommandées',
    '{count} problèmes',
    'Équipe de démonstration',
    'Visiteur de démonstration',
    'Lancement du paiement en boutique',
    'Déploiement de l’accès aux comptes',
    'Mise en service des rapports',
    'Avant cette échéance, examinez les problèmes actifs dans le domaine « {area} » ({count}).',
    'Au moment de l’évaluation, {resolved} des {total} problèmes signalés étaient corrigés ou clos. Il en restait {active} ouverts ou en cours.',
    'Testez à nouveau le bouton de paiement dans les navigateurs mobiles concernés avant d’ouvrir la fonctionnalité à davantage de clients.',
    'Testez conjointement les retards de réinitialisation du mot de passe et l’expiration des sessions. Vérifiez qu’un client existant peut se connecter.',
    'Comparez un rapport exporté aux données sources. Vérifiez les doublons et les totaux avant de publier la mise à jour des rapports.',
    'Générer une évaluation de démonstration',
    'Scénario du projet',
    'Cette démonstration utilise des recommandations préétablies et des problèmes fictifs, sans faire appel au service d’IA.',
    'Évaluation de démonstration enregistrée.',
    'Inclure la liste des problèmes et les évaluations de projet par l’IA enregistrées',
    'Classeur mis en forme avec des feuilles de calcul distinctes.',
    'Archive ZIP avec un fichier CSV par tableau.',
    'Préparation du rapport…',
    'Téléchargement lancé.',
    'Le rapport est indisponible. Réessayez dans un instant.',
  ],
  'es': [
    'Explora evaluaciones de incidencias ficticias. Elige un escenario para añadir una evaluación en esta pestaña.',
    'Historial de evaluaciones',
    'Contexto del proyecto',
    'Estado del proyecto',
    'Avance',
    'Acciones recomendadas',
    '{count} incidencias',
    'Equipo de ejemplo',
    'Visitante de ejemplo',
    'Lanzamiento del pago en tienda',
    'Despliegue del acceso a cuentas',
    'Lanzamiento de la función de informes',
    'Antes de este hito, revisa las incidencias activas de «{area}» ({count}).',
    'En el momento de la evaluación, se habían corregido o cerrado {resolved} de las {total} incidencias notificadas. Quedaban {active} abiertas o en curso.',
    'Vuelve a probar el botón de pago en los navegadores móviles afectados antes de habilitarlo para más clientes.',
    'Prueba conjuntamente los retrasos en el restablecimiento de contraseñas y la caducidad de la sesión. Comprueba que un cliente que regresa puede iniciar sesión.',
    'Compara un informe exportado con los registros de origen. Revisa las filas duplicadas y los totales antes de publicar la actualización de informes.',
    'Generar evaluación de ejemplo',
    'Escenario del proyecto',
    'Esta demostración utiliza recomendaciones de ejemplo e incidencias ficticias sin llamar al servicio de IA.',
    'Evaluación de ejemplo guardada.',
    'Incluir la lista de incidencias y las evaluaciones de proyectos con IA guardadas',
    'Libro con formato y hojas de cálculo independientes.',
    'Archivo ZIP con un archivo CSV por tabla.',
    'Preparando el informe…',
    'Descarga iniciada.',
    'El informe no está disponible. Vuelve a intentarlo en unos instantes.',
  ],
  'ms': [
    'Lihat contoh penilaian bagi isu rekaan. Pilih senario untuk menambah penilaian dalam tab ini.',
    'Log penilaian',
    'Konteks projek',
    'Kesihatan projek',
    'Kemajuan',
    'Tindakan yang disyorkan',
    '{count} isu',
    'Pasukan contoh',
    'Pelawat contoh',
    'Pelancaran pembayaran runcit',
    'Pelaksanaan akses akaun',
    'Pelancaran ciri pelaporan',
    'Sebelum mencapai pencapaian ini, semak isu aktif dalam bahagian {area} ({count}).',
    'Semasa penilaian ini dibuat, {resolved} daripada {total} isu yang dilaporkan telah dibaiki atau ditutup. Sebanyak {active} masih terbuka atau sedang ditangani.',
    'Uji semula butang pembayaran pada pelayar mudah alih yang terjejas sebelum menawarkan ciri ini kepada lebih ramai pelanggan.',
    'Uji kelewatan tetapan semula kata laluan bersama dengan tamatnya sesi. Pastikan pelanggan sedia ada dapat mendaftar masuk semula.',
    'Bandingkan laporan yang dieksport dengan rekod sumbernya. Semak baris pendua dan jumlah sebelum menerbitkan kemas kini pelaporan.',
    'Jana penilaian contoh',
    'Senario projek',
    'Demo ini menggunakan contoh cadangan dan isu rekaan tanpa menghubungi perkhidmatan AI.',
    'Penilaian contoh disimpan.',
    'Sertakan senarai isu dan penilaian projek oleh AI yang disimpan',
    'Buku kerja berformat dengan lembaran kerja yang berasingan.',
    'Arkib ZIP dengan satu fail CSV bagi setiap jadual.',
    'Sedang menyediakan laporan…',
    'Muat turun telah bermula.',
    'Laporan tidak tersedia. Cuba lagi sebentar nanti.',
  ],
  'ja': [
    '架空の課題を使った評価例を確認できます。シナリオを選ぶと、このタブに評価を追加できます。',
    '評価履歴',
    'プロジェクトの背景',
    'プロジェクトの健全性',
    '進捗',
    '推奨する対応',
    '課題 {count} 件',
    'サンプルチーム',
    'サンプル利用者',
    '小売決済機能の公開',
    'アカウントアクセス機能の展開',
    'レポート機能のリリース',
    'このマイルストーンまでに、「{area}」の対応中・未対応の課題 {count} 件を確認してください。',
    '評価時点で、報告済みの課題 {total} 件のうち {resolved} 件が修正済みまたは終了で、{active} 件が未対応または対応中でした。',
    '利用対象を広げる前に、影響を受けたモバイルブラウザーで決済ボタンを再テストしてください。',
    'パスワード再設定の遅延とセッションの期限切れが同時に起きる場合をテストし、既存の顧客がログインできることを確認してください。',
    'エクスポートしたレポートを元の記録と照合してください。レポート機能の更新を公開する前に、重複行と合計値を確認してください。',
    'サンプル評価を生成',
    'プロジェクトのシナリオ',
    'このデモは架空の課題と対応例を使用し、AI サービスには接続しません。',
    'サンプル評価を保存しました。',
    '課題一覧と保存済みの AI プロジェクト評価を含める',
    '複数のシートに分かれた書式設定済みのブック。',
    '表ごとに 1 つの CSV ファイルを含む ZIP アーカイブ。',
    'レポートを準備しています…',
    'ダウンロードを開始しました。',
    'レポートを取得できません。しばらくしてからもう一度お試しください。',
  ],
  'ko': [
    '가상 이슈에 대한 평가 예시를 살펴보세요. 시나리오를 선택하면 이 탭에 평가를 추가할 수 있습니다.',
    '평가 기록',
    '프로젝트 배경',
    '프로젝트 상태',
    '진행 상황',
    '권장 조치',
    '이슈 {count}건',
    '예시 팀',
    '예시 방문자',
    '소매 결제 기능 출시',
    '계정 접근 기능 배포',
    '보고서 기능 출시',
    '이 이정표에 도달하기 전에 ‘{area}’ 영역의 미해결 이슈 {count}건을 검토하세요.',
    '평가 시점에 보고된 이슈 {total}건 중 {resolved}건이 수정되거나 종료되었습니다. {active}건은 아직 열려 있거나 진행 중이었습니다.',
    '더 많은 고객에게 결제 기능을 공개하기 전에 영향을 받은 모바일 브라우저에서 결제 버튼을 다시 테스트하세요.',
    '비밀번호 재설정 지연과 세션 만료가 함께 발생하는 상황을 테스트하세요. 기존 고객이 다시 로그인할 수 있는지 확인하세요.',
    '내보낸 보고서와 원본 기록을 대조하세요. 보고서 업데이트를 배포하기 전에 중복 행과 합계를 확인하세요.',
    '예시 평가 생성',
    '프로젝트 시나리오',
    '이 데모는 예시 권장 사항과 가상 이슈를 사용하며 AI 서비스를 호출하지 않습니다.',
    '예시 평가를 저장했습니다.',
    '이슈 목록과 저장된 AI 프로젝트 평가 포함',
    '별도의 워크시트가 있는 서식 지정 통합 문서입니다.',
    '표마다 CSV 파일 하나가 들어 있는 ZIP 압축 파일.',
    '보고서를 준비하는 중…',
    '다운로드를 시작했습니다.',
    '보고서를 가져올 수 없습니다. 잠시 후 다시 시도하세요.',
  ],
  'pt': [
    'Explore avaliações de ocorrências fictícias. Escolha um cenário para adicionar uma avaliação neste separador.',
    'Histórico de avaliações',
    'Contexto do projeto',
    'Estado do projeto',
    'Progresso',
    'Ações recomendadas',
    '{count} ocorrências',
    'Equipa de exemplo',
    'Visitante de exemplo',
    'Lançamento do pagamento no retalho',
    'Disponibilização do acesso às contas',
    'Lançamento da funcionalidade de relatórios',
    'Antes deste marco, reveja as ocorrências ativas na área «{area}» ({count}).',
    'À data da avaliação, {resolved} das {total} ocorrências comunicadas tinham sido corrigidas ou encerradas. Restavam {active} em aberto ou em curso.',
    'Volte a testar o botão de pagamento nos navegadores móveis afetados antes de disponibilizar a funcionalidade a mais clientes.',
    'Teste em conjunto os atrasos na reposição da palavra-passe e a expiração da sessão. Confirme que um cliente que regressa consegue iniciar sessão.',
    'Compare um relatório exportado com os registos de origem. Verifique as linhas duplicadas e os totais antes de publicar a atualização dos relatórios.',
    'Gerar avaliação de exemplo',
    'Cenário do projeto',
    'Esta demonstração utiliza recomendações de exemplo e ocorrências fictícias, sem recorrer ao serviço de IA.',
    'Avaliação de exemplo guardada.',
    'Incluir a lista de ocorrências e as avaliações de projetos com IA guardadas',
    'Livro formatado com folhas de cálculo separadas.',
    'Arquivo ZIP com um ficheiro CSV por tabela.',
    'A preparar o relatório…',
    'A transferência foi iniciada.',
    'O relatório não está disponível. Tente novamente dentro de instantes.',
  ],
  'ar': [
    'اطّلع على أمثلة لتقييمات تتناول مشكلات افتراضية. اختر سيناريو لإضافة تقييم في علامة التبويب هذه.',
    'سجل التقييمات',
    'سياق المشروع',
    'حالة المشروع',
    'التقدّم',
    'الإجراءات الموصى بها',
    'عدد المشكلات: {count}',
    'فريق تجريبي',
    'زائر تجريبي',
    'إطلاق ميزة الدفع في المتجر',
    'إتاحة الوصول إلى الحسابات',
    'إطلاق ميزة التقارير',
    'قبل بلوغ هذه المرحلة، راجع المشكلات النشطة في مجال «{area}» وعددها {count}.',
    'عند إجراء التقييم، بلغ عدد المشكلات التي أُصلحت أو أُغلقت {resolved} من أصل {total} مشكلة مُبلّغ عنها. وبقيت {active} مشكلة مفتوحة أو قيد المعالجة.',
    'أعِد اختبار زر الدفع في متصفحات الجوال المتأثرة قبل إتاحة الميزة لمزيد من العملاء.',
    'اختبر تأخر إعادة تعيين كلمة المرور بالتزامن مع انتهاء صلاحية الجلسة. تأكّد من أن العميل العائد يستطيع تسجيل الدخول.',
    'قارن تقريرًا مُصدّرًا بالسجلات الأصلية. تحقّق من الصفوف المكررة والمجاميع قبل نشر تحديث التقارير.',
    'إنشاء تقييم تجريبي',
    'سيناريو المشروع',
    'يستخدم هذا العرض توصيات نموذجية ومشكلات افتراضية دون الاتصال بخدمة الذكاء الاصطناعي.',
    'حُفظ التقييم التجريبي.',
    'تضمين قائمة المشكلات وتقييمات المشاريع المحفوظة المنشأة بالذكاء الاصطناعي',
    'مصنف منسّق يتضمن أوراق عمل منفصلة.',
    'أرشيف ZIP يحتوي على ملف CSV لكل جدول.',
    'جارٍ إعداد التقرير…',
    'بدأ التنزيل.',
    'التقرير غير متاح. يُرجى المحاولة بعد قليل.',
  ],
  'hi': [
    'काल्पनिक समस्याओं की नमूना समीक्षाएँ देखें। इस टैब में समीक्षा जोड़ने के लिए कोई परिदृश्य चुनें।',
    'समीक्षा इतिहास',
    'परियोजना की पृष्ठभूमि',
    'परियोजना की स्थिति',
    'प्रगति',
    'सुझाए गए कदम',
    '{count} समस्याएँ',
    'नमूना टीम',
    'नमूना आगंतुक',
    'खुदरा चेकआउट की शुरुआत',
    'खाता ऐक्सेस सुविधा की शुरुआत',
    'रिपोर्टिंग सुविधा की रिलीज़',
    'इस पड़ाव से पहले {area} की सक्रिय समस्याओं की समीक्षा करें। इनकी संख्या {count} है।',
    'समीक्षा के समय दर्ज की गई कुल {total} समस्याओं में से {resolved} ठीक या बंद की जा चुकी थीं। शेष {active} खुली थीं या उन पर काम चल रहा था।',
    'अधिक ग्राहकों के लिए सुविधा शुरू करने से पहले प्रभावित मोबाइल ब्राउज़र पर चेकआउट बटन का फिर से परीक्षण करें।',
    'पासवर्ड रीसेट में देरी और सत्र समाप्त होने की स्थितियों का एक साथ परीक्षण करें। पुष्टि करें कि लौटने वाला ग्राहक साइन इन कर सकता है।',
    'निर्यात की गई रिपोर्ट का मूल रिकॉर्ड से मिलान करें। रिपोर्टिंग अपडेट जारी करने से पहले दोहराई गई पंक्तियों और कुल मानों की जाँच करें।',
    'नमूना समीक्षा तैयार करें',
    'परियोजना का परिदृश्य',
    'इस डेमो में उदाहरण के लिए सुझाव और काल्पनिक समस्याएँ इस्तेमाल होती हैं। एआई सेवा को कॉल नहीं किया जाता।',
    'नमूना समीक्षा सहेजी गई।',
    'समस्याओं की सूची और सहेजी गई एआई परियोजना समीक्षाएँ शामिल करें',
    'अलग-अलग वर्कशीट वाली प्रारूपित वर्कबुक।',
    'हर तालिका के लिए एक CSV फ़ाइल वाला ZIP संग्रह।',
    'रिपोर्ट तैयार की जा रही है…',
    'डाउनलोड शुरू हो गया है।',
    'रिपोर्ट अभी उपलब्ध नहीं है। कुछ देर बाद फिर से प्रयास करें।',
  ],
};
for (const [code, values] of Object.entries(sampleReviewTranslations)) {
  Object.assign(dictionaries[code], Object.fromEntries(sampleReviewKeys.map((key,index)=>[key,values[index]])));
}

const projectReviewKeys = [
  'AI project reviews','Generate review','Opened the saved daily review.',
  'A teammate is generating the review. It will open here when ready.',
  'The review could not be completed. Please try again.',
  'One review per project per UTC day. Everyone in the project sees the same review.',
  'Track project health, progress and recommended actions over time.',
  'No reviews yet',
  'Generate a review to save the first assessment for your team.',
  'Show older reviews',
  'Generate project review',
  'Project context (optional)',
  'Industry, project type, current milestone or review focus',
  'The AI uses this context, issue counts, priority issue titles and the previous review.',
  'Reviewing project issues…',
  'Project review saved.',
  'Report an issue before generating a project review.',
  'The review expired. Please generate it again.',
];
const projectReviewTranslations = {
  'zh-CN':['AI 项目评估','生成评估',
    '已打开保存的每日评估。','一位团队成员正在生成评估。完成后将在此处打开。','评估未能完成，请重试。','每个项目每天（UTC）可生成一次评估。所有项目成员都能看到同一份评估。',
    '持续跟踪项目健康状况、进展和建议措施。',
    '暂无评估',
    '生成评估，为团队保存第一份项目评估记录。',
    '查看更早的评估',
    '生成项目评估',
    '项目背景（可选）',
    '行业、项目类型、当前里程碑或评估重点',
    'AI 会参考项目背景、问题数量、重点问题的标题和上一次评估。',
    '正在评估项目问题…',
    '项目评估已保存。',
    '请先报告一个问题，再生成项目评估。',
    '本次评估已过期，请重新生成。',
  ],
  'zh-TW':['AI 專案評估','產生評估',
    '已開啟儲存的每日評估。','一位團隊成員正在產生評估。完成後會在此開啟。','無法完成評估，請再試一次。','每個專案每天（UTC）可產生一次評估。所有專案成員都會看到同一份評估。',
    '持續追蹤專案健康狀況、進度及建議措施。',
    '尚無評估',
    '產生評估，為團隊儲存第一份專案評估紀錄。',
    '查看更早的評估',
    '產生專案評估',
    '專案背景（選填）',
    '產業、專案類型、目前的里程碑或評估重點',
    'AI 會參考專案背景、問題數量、重點問題的標題及上一次評估。',
    '正在評估專案問題…',
    '已儲存專案評估。',
    '請先回報一個問題，再產生專案評估。',
    '本次評估已過期，請重新產生。',
  ],
  de:['KI-Projektbewertungen','Bewertung erstellen',
    'Die gespeicherte Tagesbewertung wurde geöffnet.','Ein Teammitglied erstellt die Bewertung. Sie wird hier geöffnet, sobald sie fertig ist.','Die Bewertung konnte nicht abgeschlossen werden. Bitte erneut versuchen.','Eine Bewertung pro Projekt und UTC-Tag. Alle Projektmitglieder sehen dieselbe Bewertung.',
    'Verfolge den Projektzustand, den Fortschritt und die empfohlenen Maßnahmen im Zeitverlauf.',
    'Noch keine Bewertungen',
    'Erstelle die erste Projektbewertung für dein Team.',
    'Ältere Bewertungen anzeigen',
    'Projektbewertung erstellen',
    'Projektkontext (optional)',
    'Branche, Projektart, aktueller Meilenstein oder Bewertungsschwerpunkt',
    'Die KI berücksichtigt diesen Kontext, die Anzahl der Tickets, die Titel priorisierter Tickets und die vorherige Bewertung.',
    'Projekttickets werden ausgewertet…',
    'Projektbewertung gespeichert.',
    'Melde zuerst ein Ticket, um eine Projektbewertung zu erstellen.',
    'Die Bewertung ist abgelaufen. Bitte erstelle sie erneut.',
  ],
  fr:['Évaluations de projet par l’IA','Générer une évaluation',
    'L’évaluation du jour a été ouverte.','Un membre de l’équipe génère l’évaluation. Elle s’ouvrira ici dès qu’elle sera prête.','L’évaluation a échoué. Veuillez réessayer.','Une évaluation par projet et par jour (UTC). Tous les membres du projet voient la même évaluation.',
    'Suivez l’état du projet, son avancement et les actions recommandées au fil du temps.',
    'Aucune évaluation pour le moment',
    'Générez une évaluation pour enregistrer le premier bilan de votre équipe.',
    'Afficher les évaluations précédentes',
    'Générer une évaluation du projet',
    'Contexte du projet (facultatif)',
    'Secteur, type de projet, jalon actuel ou point à examiner',
    'L’IA utilise ce contexte, le nombre de problèmes, les titres des problèmes prioritaires et l’évaluation précédente.',
    'Analyse des problèmes du projet…',
    'Évaluation du projet enregistrée.',
    'Signalez un problème avant de générer une évaluation du projet.',
    'L’évaluation a expiré. Veuillez la générer à nouveau.',
  ],
  es:['Evaluaciones de proyectos con IA','Generar evaluación',
    'Se abrió la evaluación guardada del día.','Alguien del equipo está generando la evaluación. Se abrirá aquí cuando esté lista.','No se pudo completar la evaluación. Inténtalo de nuevo.','Una evaluación por proyecto y día (UTC). Todos los miembros del proyecto ven la misma evaluación.',
    'Sigue el estado del proyecto, su avance y las acciones recomendadas a lo largo del tiempo.',
    'Todavía no hay evaluaciones',
    'Genera una evaluación para guardar el primer análisis de tu equipo.',
    'Ver evaluaciones anteriores',
    'Generar evaluación del proyecto',
    'Contexto del proyecto (opcional)',
    'Sector, tipo de proyecto, hito actual o aspecto que se debe evaluar',
    'La IA utiliza este contexto, el número de incidencias, los títulos de las incidencias prioritarias y la evaluación anterior.',
    'Evaluando las incidencias del proyecto…',
    'Evaluación del proyecto guardada.',
    'Registra una incidencia antes de generar una evaluación del proyecto.',
    'La evaluación ha caducado. Vuelve a generarla.',
  ],
  ms:['Penilaian projek oleh AI','Jana penilaian',
    'Penilaian harian yang disimpan telah dibuka.','Ahli pasukan sedang menjana penilaian. Penilaian akan dibuka di sini apabila siap.','Penilaian tidak dapat diselesaikan. Sila cuba lagi.','Satu penilaian bagi setiap projek sehari (UTC). Semua ahli projek melihat penilaian yang sama.',
    'Pantau kesihatan projek, kemajuan dan tindakan yang disyorkan dari semasa ke semasa.',
    'Belum ada penilaian',
    'Jana penilaian untuk menyimpan penilaian pertama pasukan anda.',
    'Lihat penilaian terdahulu',
    'Jana penilaian projek',
    'Konteks projek (pilihan)',
    'Industri, jenis projek, sasaran semasa atau fokus penilaian',
    'AI menggunakan konteks ini, bilangan isu, tajuk isu keutamaan dan penilaian sebelumnya.',
    'Sedang menilai isu projek…',
    'Penilaian projek disimpan.',
    'Laporkan satu isu sebelum menjana penilaian projek.',
    'Penilaian telah tamat tempoh. Sila jana semula.',
  ],
  ja:['AIプロジェクト評価','評価を生成',
    '保存済みの本日の評価を開きました。','チームメンバーが評価を生成しています。完了するとここに表示されます。','評価を完了できませんでした。もう一度お試しください。','評価はプロジェクトごとに1日（UTC）1回です。すべてのメンバーに同じ評価が表示されます。',
    'プロジェクトの健全性、進捗、推奨する対応の推移を確認できます。',
    '評価はまだありません',
    '評価を生成して、チームの最初の評価を保存しましょう。',
    '以前の評価を表示',
    'プロジェクト評価を生成',
    'プロジェクトの背景（任意）',
    '業種、プロジェクトの種類、現在のマイルストーン、評価の重点項目など',
    'AI はこの背景情報、課題の件数、優先度の高い課題のタイトル、前回の評価を参照します。',
    'プロジェクトの課題を評価しています…',
    'プロジェクト評価を保存しました。',
    'プロジェクト評価を生成する前に、課題を報告してください。',
    '評価の有効期限が切れました。もう一度生成してください。',
  ],
  ko:['AI 프로젝트 평가','평가 생성',
    '저장된 일일 평가를 열었습니다.','팀원이 평가를 생성하고 있습니다. 완료되면 여기에 표시됩니다.','평가를 완료하지 못했습니다. 다시 시도해 주세요.','프로젝트마다 하루(UTC 기준)에 한 번 평가를 생성합니다. 모든 프로젝트 구성원이 같은 평가를 봅니다.',
    '시간에 따른 프로젝트 상태, 진행 상황 및 권장 조치를 확인하세요.',
    '아직 평가가 없습니다',
    '평가를 생성하여 팀의 첫 번째 평가를 저장하세요.',
    '이전 평가 보기',
    '프로젝트 평가 생성',
    '프로젝트 배경 (선택 사항)',
    '업종, 프로젝트 유형, 현재 마일스톤 또는 평가 중점 사항',
    'AI는 이 배경 정보, 이슈 수, 우선순위가 높은 이슈 제목과 이전 평가를 참고합니다.',
    '프로젝트 이슈를 평가하는 중…',
    '프로젝트 평가를 저장했습니다.',
    '프로젝트 평가를 생성하기 전에 이슈를 등록하세요.',
    '평가가 만료되었습니다. 다시 생성하세요.',
  ],
  pt:['Avaliações de projetos com IA','Gerar avaliação',
    'A avaliação diária guardada foi aberta.','Um membro da equipa está a gerar a avaliação. Esta abrirá aqui quando estiver pronta.','Não foi possível concluir a avaliação. Tente novamente.','Uma avaliação por projeto por dia (UTC). Todos os membros do projeto veem a mesma avaliação.',
    'Acompanhe o estado do projeto, o progresso e as ações recomendadas ao longo do tempo.',
    'Ainda não há avaliações',
    'Gere uma avaliação para guardar o primeiro balanço da sua equipa.',
    'Mostrar avaliações anteriores',
    'Gerar avaliação do projeto',
    'Contexto do projeto (opcional)',
    'Setor, tipo de projeto, marco atual ou foco da avaliação',
    'A IA utiliza este contexto, o número de ocorrências, os títulos das ocorrências prioritárias e a avaliação anterior.',
    'A avaliar as ocorrências do projeto…',
    'Avaliação do projeto guardada.',
    'Registe uma ocorrência antes de gerar uma avaliação do projeto.',
    'A avaliação expirou. Volte a gerá-la.',
  ],
  ar:['تقييمات المشاريع بالذكاء الاصطناعي','إنشاء تقييم',
    'فُتح التقييم اليومي المحفوظ.','يُنشئ أحد أعضاء الفريق التقييم. سيُفتح هنا عندما يصبح جاهزًا.','تعذّر إكمال التقييم. يُرجى المحاولة مجددًا.','تقييم واحد لكل مشروع يوميًا بالتوقيت العالمي المنسق (UTC). يرى جميع أعضاء المشروع التقييم نفسه.',
    'تابع حالة المشروع وتقدّمه والإجراءات الموصى بها بمرور الوقت.',
    'لا توجد تقييمات حتى الآن',
    'أنشئ تقييمًا لحفظ أول تقييم لفريقك.',
    'عرض التقييمات السابقة',
    'إنشاء تقييم للمشروع',
    'سياق المشروع (اختياري)',
    'القطاع أو نوع المشروع أو المرحلة الحالية أو محور التقييم',
    'يستخدم الذكاء الاصطناعي هذا السياق وعدد المشكلات وعناوين المشكلات ذات الأولوية والتقييم السابق.',
    'جارٍ تقييم مشكلات المشروع…',
    'حُفظ تقييم المشروع.',
    'أبلِغ عن مشكلة قبل إنشاء تقييم للمشروع.',
    'انتهت صلاحية التقييم. يُرجى إنشاؤه مجددًا.',
  ],
  hi:['एआई परियोजना समीक्षाएँ','समीक्षा तैयार करें',
    'सहेजी गई दैनिक समीक्षा खुल गई है।','टीम का एक सदस्य समीक्षा तैयार कर रहा है। तैयार होने पर यह यहाँ खुल जाएगी।','समीक्षा पूरी नहीं हो सकी। कृपया फिर से प्रयास करें।','हर परियोजना के लिए प्रतिदिन एक समीक्षा (UTC के अनुसार)। परियोजना के सभी सदस्यों को एक ही समीक्षा दिखाई देती है।',
    'समय के साथ परियोजना की स्थिति, प्रगति और सुझाए गए कदमों पर नज़र रखें।',
    'अभी तक कोई समीक्षा नहीं है',
    'अपनी टीम का पहला आकलन सहेजने के लिए समीक्षा तैयार करें।',
    'पुरानी समीक्षाएँ देखें',
    'परियोजना समीक्षा तैयार करें',
    'परियोजना की पृष्ठभूमि (वैकल्पिक)',
    'उद्योग, परियोजना का प्रकार, वर्तमान पड़ाव या समीक्षा का मुख्य विषय',
    'एआई इस पृष्ठभूमि, समस्याओं की संख्या, प्राथमिकता वाली समस्याओं के शीर्षकों और पिछली समीक्षा का उपयोग करता है।',
    'परियोजना की समस्याओं की समीक्षा की जा रही है…',
    'परियोजना समीक्षा सहेजी गई।',
    'परियोजना समीक्षा तैयार करने से पहले एक समस्या दर्ज करें।',
    'समीक्षा की समय-सीमा समाप्त हो गई है। कृपया इसे फिर से तैयार करें।',
  ],
};
for (const [code, values] of Object.entries(projectReviewTranslations)) {
  Object.assign(dictionaries[code], Object.fromEntries(projectReviewKeys.map((key,index)=>[key,values[index]])));
}

const projectReportKeys = [
  'Project deadline (UTC, optional)',
  'Includes project duration, daily rates, fixed and closed totals, and a deadline forecast.',
  'Include AI comments using project statistics sent to OpenAI',
];
const projectReportTranslations = {
  'zh-CN':['项目截止日期（UTC，可选）','包括项目时长、每日平均数、已修复及已关闭的问题数，以及能否按期完成的预测。','使用发送至 OpenAI 的项目统计数据生成 AI 评语'],
  'zh-TW':['專案截止日期（UTC，選填）','包含專案時長、每日平均數、已修復及已關閉的問題數，以及能否如期完成的預測。','使用傳送至 OpenAI 的專案統計資料產生 AI 評語'],
  de:['Projektfrist (UTC, optional)','Enthält Projektdauer, Tagesdurchschnitte, behobene und geschlossene Vorgänge sowie eine Terminprognose.','KI-Kommentare anhand von an OpenAI gesendeten Projektstatistiken einbeziehen'],
  fr:['Échéance du projet (UTC, facultative)','Inclut la durée du projet, les moyennes quotidiennes, les totaux des tickets corrigés et clos et une prévision pour l’échéance.','Inclure des commentaires IA à partir des statistiques du projet envoyées à OpenAI'],
  es:['Fecha límite del proyecto (UTC, opcional)','Incluye la duración del proyecto, los promedios diarios, los totales de incidencias corregidas y cerradas y una previsión de cumplimiento del plazo.','Incluir comentarios de IA a partir de las estadísticas del proyecto enviadas a OpenAI'],
  ms:['Tarikh akhir projek (UTC, pilihan)','Termasuk tempoh projek, purata harian, jumlah isu dibaiki dan ditutup serta ramalan pencapaian tarikh akhir.','Sertakan ulasan AI menggunakan statistik projek yang dihantar ke OpenAI'],
  ja:['プロジェクトの期限（UTC、任意）','プロジェクト期間、1日あたりの平均、修正済み・終了した課題数、期限に間に合うかの予測を含みます。','プロジェクト統計を OpenAI に送信して AI のコメントを含める'],
  ko:['프로젝트 마감일(UTC, 선택 사항)','프로젝트 기간, 일평균, 수정 및 종료된 이슈 수, 마감일 달성 전망을 포함합니다.','프로젝트 통계를 OpenAI에 전송하여 AI 의견 포함'],
  pt:['Prazo do projeto (UTC, opcional)','Inclui a duração do projeto, as médias diárias, os totais de problemas corrigidos e encerrados e uma previsão de cumprimento do prazo.','Incluir comentários de IA com base nas estatísticas do projeto enviadas à OpenAI'],
  ar:['الموعد النهائي للمشروع (UTC، اختياري)','يتضمن مدة المشروع والمعدلات اليومية وعدد المشكلات التي تم إصلاحها وإغلاقها وتوقع الالتزام بالموعد النهائي.','تضمين تعليقات الذكاء الاصطناعي باستخدام إحصاءات المشروع المرسلة إلى OpenAI'],
  hi:['प्रोजेक्ट की समय सीमा (UTC, वैकल्पिक)','इसमें प्रोजेक्ट की अवधि, दैनिक औसत, ठीक किए गए और बंद किए गए मुद्दों की संख्या और समय सीमा का अनुमान शामिल है।','OpenAI को भेजे गए प्रोजेक्ट आँकड़ों के आधार पर AI की टिप्पणियाँ शामिल करें'],
};
for (const [code, values] of Object.entries(projectReportTranslations)) {
  Object.assign(dictionaries[code], Object.fromEntries(projectReportKeys.map((key,index)=>[key,values[index]])));
}

for(const [code,label] of Object.entries({
  'zh-CN':'显示更多工作区域','zh-TW':'顯示更多工作區域',de:'Weitere Arbeitsbereiche anzeigen',
  fr:'Afficher plus de domaines',es:'Mostrar más áreas de trabajo',ms:'Tunjukkan lebih banyak bidang kerja',
  ja:'作業領域をさらに表示',ko:'작업 영역 더 보기',pt:'Mostrar mais áreas de trabalho',ar:'عرض المزيد من مجالات العمل',hi:'और कार्य क्षेत्र दिखाएँ',
}))dictionaries[code]['Show more work areas']=label;

const workspaceLoadKeys = [
  'Loading remaining issues…', 'Could not load all issues.',
  'Loading issue activity…', 'Could not load issue activity.',
  'Loading latest issue history…', 'Could not load the latest issue history.',
];
const workspaceLoadTranslations = {
  'zh-CN':['正在加载其余问题…','无法加载所有问题。','正在加载问题活动…','无法加载问题活动。','正在加载最新的问题历史…','无法加载最新的问题历史。'],
  'zh-TW':['正在載入其餘問題…','無法載入所有問題。','正在載入問題活動…','無法載入問題活動。','正在載入最新的問題歷程…','無法載入最新的問題歷程。'],
  de:['Weitere Vorgänge werden geladen…','Nicht alle Vorgänge konnten geladen werden.','Vorgangsaktivitäten werden geladen…','Vorgangsaktivitäten konnten nicht geladen werden.','Der neueste Verlauf wird geladen…','Der neueste Verlauf konnte nicht geladen werden.'],
  fr:['Chargement des autres tickets…','Impossible de charger tous les tickets.','Chargement de l’activité des tickets…','Impossible de charger l’activité des tickets.','Chargement du dernier historique du ticket…','Impossible de charger le dernier historique du ticket.'],
  es:['Cargando las incidencias restantes…','No se pudieron cargar todas las incidencias.','Cargando la actividad de las incidencias…','No se pudo cargar la actividad de las incidencias.','Cargando el historial más reciente de la incidencia…','No se pudo cargar el historial más reciente de la incidencia.'],
  ms:['Memuatkan isu selebihnya…','Tidak dapat memuatkan semua isu.','Memuatkan aktiviti isu…','Tidak dapat memuatkan aktiviti isu.','Memuatkan sejarah isu terkini…','Tidak dapat memuatkan sejarah isu terkini.'],
  ja:['残りの課題を読み込み中…','すべての課題を読み込めませんでした。','課題のアクティビティを読み込み中…','課題のアクティビティを読み込めませんでした。','最新の課題履歴を読み込み中…','最新の課題履歴を読み込めませんでした。'],
  ko:['나머지 이슈 불러오는 중…','모든 이슈를 불러오지 못했습니다.','이슈 활동 불러오는 중…','이슈 활동을 불러오지 못했습니다.','최신 이슈 기록 불러오는 중…','최신 이슈 기록을 불러오지 못했습니다.'],
  pt:['Carregando os problemas restantes…','Não foi possível carregar todos os problemas.','Carregando a atividade dos problemas…','Não foi possível carregar a atividade dos problemas.','Carregando o histórico mais recente do problema…','Não foi possível carregar o histórico mais recente do problema.'],
  ar:['جارٍ تحميل المشكلات المتبقية…','تعذّر تحميل كل المشكلات.','جارٍ تحميل نشاط المشكلات…','تعذّر تحميل نشاط المشكلات.','جارٍ تحميل أحدث سجل للمشكلة…','تعذّر تحميل أحدث سجل للمشكلة.'],
  hi:['बाकी मुद्दे लोड हो रहे हैं…','सभी मुद्दे लोड नहीं हो सके।','मुद्दों की गतिविधि लोड हो रही है…','मुद्दों की गतिविधि लोड नहीं हो सकी।','मुद्दे का नवीनतम इतिहास लोड हो रहा है…','मुद्दे का नवीनतम इतिहास लोड नहीं हो सका।'],
};
for (const [code, values] of Object.entries(workspaceLoadTranslations)) {
  Object.assign(dictionaries[code], Object.fromEntries(workspaceLoadKeys.map((key,index)=>[key,values[index]])));
}

const adminLoadKeys = ['Loading storage usage…','Loading project settings…','Project settings could not be loaded.','Loading attachment usage…','Loading…'];
const adminLoadTranslations = {
  'zh-CN':['正在加载存储用量…','正在加载项目设置…','无法加载项目设置。','正在加载附件用量…','正在加载…'],
  'zh-TW':['正在載入儲存用量…','正在載入專案設定…','無法載入專案設定。','正在載入附件用量…','正在載入…'],
  de:['Speichernutzung wird geladen…','Projekteinstellungen werden geladen…','Projekteinstellungen konnten nicht geladen werden.','Speichernutzung für Anhänge wird geladen…','Wird geladen…'],
  fr:['Chargement de l’utilisation du stockage…','Chargement des paramètres du projet…','Impossible de charger les paramètres du projet.','Chargement du stockage des pièces jointes…','Chargement…'],
  es:['Cargando el uso del almacenamiento…','Cargando los ajustes del proyecto…','No se pudieron cargar los ajustes del proyecto.','Cargando el uso de almacenamiento de los archivos adjuntos…','Cargando…'],
  ms:['Memuatkan penggunaan storan…','Memuatkan tetapan projek…','Tetapan projek tidak dapat dimuatkan.','Memuatkan penggunaan storan lampiran…','Memuatkan…'],
  ja:['ストレージ使用量を読み込み中…','プロジェクト設定を読み込み中…','プロジェクト設定を読み込めませんでした。','添付ファイルの使用量を読み込み中…','読み込み中…'],
  ko:['저장 공간 사용량 불러오는 중…','프로젝트 설정 불러오는 중…','프로젝트 설정을 불러오지 못했습니다.','첨부 파일 사용량 불러오는 중…','불러오는 중…'],
  pt:['Carregando o uso do armazenamento…','Carregando as configurações do projeto…','Não foi possível carregar as configurações do projeto.','Carregando o uso de armazenamento dos anexos…','Carregando…'],
  ar:['جارٍ تحميل استخدام التخزين…','جارٍ تحميل إعدادات المشروع…','تعذّر تحميل إعدادات المشروع.','جارٍ تحميل استخدام تخزين المرفقات…','جارٍ التحميل…'],
  hi:['संग्रहण उपयोग लोड हो रहा है…','प्रोजेक्ट सेटिंग लोड हो रही हैं…','प्रोजेक्ट सेटिंग लोड नहीं हो सकीं।','अटैचमेंट संग्रहण उपयोग लोड हो रहा है…','लोड हो रहा है…'],
};
for(const [code,values] of Object.entries(adminLoadTranslations)){
  Object.assign(dictionaries[code],Object.fromEntries(adminLoadKeys.map((key,index)=>[key,values[index]])));
}

const memberAccessKeys=["Inactive", "Deleted", "Change access", "Save changes", "Delete member", "Select an account state.", "Deletion permanently disables this account and keeps its issue history.", "This member can sign in and receive assignments again.", "This member will be signed out and cannot sign in or receive new assignments.", "Access could not be changed. Refresh the member list."];
const memberAccessTranslations={
  "zh-CN":["未启用", "已删除", "更改访问权限", "保存更改", "删除成员", "请选择账户状态。", "删除将永久停用此账户，并保留其问题记录。", "此成员将可以重新登录并接受任务。", "此成员将退出登录，且无法登录或接受新任务。", "无法更改访问权限。请刷新成员列表。"],
  "zh-TW":["未啟用", "已刪除", "變更存取權", "儲存變更", "刪除成員", "請選擇帳戶狀態。", "刪除將永久停用此帳戶，並保留其問題記錄。", "此成員將可重新登入並接受指派。", "此成員將被登出，且無法登入或接受新的指派。", "無法變更存取權。請重新整理成員清單。"],
  "de":["Inaktiv", "Gelöscht", "Zugriff ändern", "Änderungen speichern", "Mitglied löschen", "Kontostatus auswählen.", "Das Konto wird dauerhaft deaktiviert. Der Vorgangsverlauf bleibt erhalten.", "Dieses Mitglied kann sich wieder anmelden und Aufgaben erhalten.", "Das Mitglied wird abgemeldet und kann sich weder anmelden noch neue Aufgaben erhalten.", "Zugriff konnte nicht geändert werden. Bitte die Mitgliederliste aktualisieren."],
  "fr":["Inactif", "Supprimé", "Modifier l’accès", "Enregistrer", "Supprimer le membre", "Sélectionnez un état du compte.", "La suppression désactive définitivement ce compte et conserve son historique de tickets.", "Ce membre pourra de nouveau se connecter et recevoir des tickets.", "Ce membre sera déconnecté et ne pourra plus se connecter ni recevoir de nouveaux tickets.", "Impossible de modifier l’accès. Actualisez la liste des membres."],
  "es":["Inactivo", "Eliminado", "Cambiar acceso", "Guardar cambios", "Eliminar miembro", "Selecciona un estado de cuenta.", "La eliminación desactiva la cuenta permanentemente y conserva su historial de incidencias.", "Este miembro podrá volver a iniciar sesión y recibir asignaciones.", "Se cerrará su sesión y no podrá iniciar sesión ni recibir nuevas asignaciones.", "No se pudo cambiar el acceso. Actualiza la lista de miembros."],
  "ms":["Tidak aktif", "Dipadam", "Ubah akses", "Simpan perubahan", "Padam ahli", "Pilih status akaun.", "Pemadaman menyahaktifkan akaun ini secara kekal dan mengekalkan sejarah isunya.", "Ahli ini boleh log masuk dan menerima tugasan semula.", "Ahli ini akan dilog keluar dan tidak boleh log masuk atau menerima tugasan baharu.", "Akses tidak dapat diubah. Muat semula senarai ahli."],
  "ja":["無効", "削除済み", "アクセス権を変更", "変更を保存", "メンバーを削除", "アカウントの状態を選択してください。", "削除するとアカウントは永久に無効になります。課題の履歴は保持されます。", "このメンバーは再びサインインし、課題の割り当てを受けられます。", "このメンバーはサインアウトされ、サインインや新しい課題の割り当てができなくなります。", "アクセス権を変更できませんでした。メンバー一覧を更新してください。"],
  "ko":["비활성", "삭제됨", "접근 권한 변경", "변경 사항 저장", "구성원 삭제", "계정 상태를 선택하세요.", "삭제하면 계정이 영구적으로 비활성화되며 이슈 기록은 유지됩니다.", "이 구성원은 다시 로그인하고 업무를 배정받을 수 있습니다.", "이 구성원은 로그아웃되며 로그인하거나 새 업무를 배정받을 수 없습니다.", "접근 권한을 변경하지 못했습니다. 구성원 목록을 새로 고치세요."],
  "pt":["Inativo", "Eliminado", "Alterar acesso", "Guardar alterações", "Eliminar membro", "Selecione um estado da conta.", "A eliminação desativa permanentemente a conta e mantém o histórico de problemas.", "Este membro poderá voltar a iniciar sessão e a receber tarefas.", "A sessão deste membro será encerrada. Não poderá iniciar sessão nem receber novas tarefas.", "Não foi possível alterar o acesso. Atualize a lista de membros."],
  "ar":["غير نشط", "محذوف", "تغيير الوصول", "حفظ التغييرات", "حذف العضو", "اختر حالة الحساب.", "يؤدي الحذف إلى تعطيل الحساب نهائيًا مع الاحتفاظ بسجل المشكلات.", "سيتمكّن هذا العضو من تسجيل الدخول وتلقي التكليفات مجددًا.", "سيُسجّل خروج هذا العضو ولن يتمكن من تسجيل الدخول أو تلقي تكليفات جديدة.", "تعذّر تغيير الوصول. حدّث قائمة الأعضاء."],
  "hi":["निष्क्रिय", "हटाया गया", "पहुँच बदलें", "बदलाव सहेजें", "सदस्य हटाएँ", "खाते की स्थिति चुनें।", "हटाने पर खाता स्थायी रूप से बंद हो जाएगा और उसकी समस्याओं का इतिहास सुरक्षित रहेगा।", "यह सदस्य फिर से साइन इन कर सकेगा और इसे काम सौंपा जा सकेगा।", "इस सदस्य को साइन आउट कर दिया जाएगा। यह साइन इन नहीं कर सकेगा और इसे नया काम नहीं सौंपा जा सकेगा।", "पहुँच नहीं बदली जा सकी। सदस्य सूची रीफ़्रेश करें।"],
};
for(const [code,values] of Object.entries(memberAccessTranslations)){
  Object.assign(dictionaries[code],Object.fromEntries(memberAccessKeys.map((key,index)=>[key,values[index]])));
}

const dueIssueKeys=['Issues due today','Due issues','Go to Due issues','Due today','Overdue','No issues due today or overdue.','Unsent comment'];
const dueIssueTranslations={
  'zh-CN':['今日到期的问题','到期问题','前往到期问题','今日到期','已逾期','没有今日到期或已逾期的问题。','未提交的评论'],
  'zh-TW':['今日到期的問題','到期問題','前往到期問題','今日到期','已逾期','沒有今日到期或已逾期的問題。','未送出的留言'],
  de:['Heute fällige Issues','Fällige Issues','Zu den fälligen Issues','Heute fällig','Überfällig','Keine heute fälligen oder überfälligen Issues.','Nicht gesendeter Kommentar'],
  fr:['Problèmes à traiter aujourd’hui','Problèmes arrivés à échéance','Accéder aux problèmes arrivés à échéance','Échéance aujourd’hui','En retard','Aucun problème à échéance aujourd’hui ou en retard.','Commentaire non envoyé'],
  es:['Incidencias que vencen hoy','Incidencias pendientes de plazo','Ir a las incidencias pendientes de plazo','Vence hoy','Vencida','No hay incidencias que venzan hoy o estén vencidas.','Comentario sin enviar'],
  ms:['Isu yang perlu diselesaikan hari ini','Isu yang sudah sampai tarikh akhir','Pergi ke isu yang sudah sampai tarikh akhir','Tarikh akhir hari ini','Lewat','Tiada isu yang sampai tarikh akhir hari ini atau sudah lewat.','Komen yang belum dihantar'],
  ja:['本日期限の課題','期限が来た課題','期限が来た課題に移動','本日期限','期限超過','本日期限または期限超過の課題はありません。','未送信のコメント'],
  ko:['오늘 마감되는 이슈','마감일이 도래한 이슈','마감일이 도래한 이슈로 이동','오늘 마감','기한 초과','오늘 마감되거나 기한을 넘긴 이슈가 없습니다.','전송되지 않은 댓글'],
  pt:['Problemas com prazo hoje','Problemas com prazo atingido','Ir para problemas com prazo atingido','Prazo hoje','Em atraso','Não há problemas com prazo hoje ou em atraso.','Comentário não enviado'],
  ar:['المشكلات المستحقة اليوم','المشكلات المستحقة','الانتقال إلى المشكلات المستحقة','مستحقة اليوم','متأخرة','لا توجد مشكلات مستحقة اليوم أو متأخرة.','تعليق غير مرسل'],
  hi:['आज देय समस्याएँ','देय समस्याएँ','देय समस्याओं पर जाएँ','आज देय','समय सीमा पार','आज देय या समय सीमा पार कर चुकी कोई समस्या नहीं है।','न भेजी गई टिप्पणी'],
};
for(const [code,values] of Object.entries(dueIssueTranslations)){
  Object.assign(dictionaries[code],Object.fromEntries(dueIssueKeys.map((key,index)=>[key,values[index]])));
}

const healthKeys=['Issue warnings','No issue warnings.','The assignee cannot sign in to work on this issue.','The reporter cannot sign in to verify and close this issue.','Unresolved for {days} days','Issues are flagged after {days} unresolved days.','Unresolved issue warning (days)','Some issues need attention.','View health report','Refresh report','Project deadline tomorrow ({date} UTC).','Project deadline in {days} days ({date} UTC).'];
const healthTranslations={
  'zh-CN':['问题警告','没有问题警告。','负责人无法登录处理此问题。','报告人无法登录验证并关闭此问题。','已连续 {days} 天未解决','问题连续 {days} 天未解决时会显示警告。','未解决问题警告阈值（天）','有些问题需要处理。','查看健康报告','刷新报告','项目将于明天到期（{date} UTC）。','项目将在 {days} 天后到期（{date} UTC）。'],
  'zh-TW':['問題警告','沒有問題警告。','負責人無法登入處理此問題。','回報者無法登入驗證並關閉此問題。','已連續 {days} 天未解決','問題連續 {days} 天未解決時會顯示警告。','未解決問題警告門檻（天）','有些問題需要處理。','檢視健康報告','重新整理報告','專案將於明天到期（{date} UTC）。','專案將在 {days} 天後到期（{date} UTC）。'],
  de:['Issue-Warnungen','Keine Issue-Warnungen.','Die zugewiesene Person kann sich zur Bearbeitung nicht anmelden.','Die meldende Person kann sich zur Prüfung und zum Schließen nicht anmelden.','Seit {days} Tagen ungelöst','Nach {days} ungelösten Tagen erscheint eine Warnung.','Warnschwelle für ungelöste Issues (Tage)','Einige Issues benötigen Aufmerksamkeit.','Zustandsbericht ansehen','Bericht aktualisieren','Die Projektfrist endet morgen ({date} UTC).','Die Projektfrist endet in {days} Tagen ({date} UTC).'],
  fr:['Alertes sur les tickets','Aucune alerte sur les tickets.','La personne assignée ne peut pas se connecter pour traiter ce ticket.','La personne ayant signalé ce ticket ne peut pas se connecter pour le vérifier et le fermer.','Non résolu depuis {days} jours','Une alerte apparaît après {days} jours sans résolution.','Seuil d’alerte des tickets non résolus (jours)','Certains tickets nécessitent votre attention.','Voir le rapport','Actualiser le rapport','Le projet arrive à échéance demain ({date} UTC).','Le projet arrive à échéance dans {days} jours ({date} UTC).'],
  es:['Avisos de incidencias','No hay avisos de incidencias.','La persona asignada no puede iniciar sesión para atender esta incidencia.','Quien abrió la incidencia no puede iniciar sesión para verificarla y cerrarla.','Sin resolver durante {days} días','Se muestra un aviso tras {days} días sin resolución.','Umbral de aviso para incidencias sin resolver (días)','Algunas incidencias requieren atención.','Ver informe de estado','Actualizar informe','El proyecto vence mañana ({date} UTC).','El proyecto vence en {days} días ({date} UTC).'],
  ms:['Amaran isu','Tiada amaran isu.','Penerima tugas tidak boleh log masuk untuk menangani isu ini.','Pelapor tidak boleh log masuk untuk mengesahkan dan menutup isu ini.','Belum selesai selama {days} hari','Amaran dipaparkan selepas {days} hari tanpa penyelesaian.','Ambang amaran isu belum selesai (hari)','Beberapa isu memerlukan perhatian.','Lihat laporan kesihatan','Muat semula laporan','Tarikh akhir projek ialah esok ({date} UTC).','Tarikh akhir projek dalam {days} hari ({date} UTC).'],
  ja:['課題の警告','課題の警告はありません。','担当者がログインしてこの課題に対応できません。','報告者がログインしてこの課題を確認し、クローズできません。','{days} 日間未解決','未解決の期間が {days} 日に達すると警告を表示します。','未解決の課題に警告を出すまでの日数','対応が必要な課題があります。','健全性レポートを見る','レポートを更新','プロジェクトの期限は明日（{date} UTC）です。','プロジェクトの期限まであと {days} 日（{date} UTC）です。'],
  ko:['이슈 경고','이슈 경고가 없습니다.','담당자가 로그인하여 이 이슈를 처리할 수 없습니다.','보고자가 로그인하여 이 이슈를 확인하고 닫을 수 없습니다.','{days}일 동안 미해결','미해결 상태가 {days}일 이상 지속되면 경고가 표시됩니다.','미해결 이슈 경고 기준(일)','확인이 필요한 이슈가 있습니다.','상태 보고서 보기','보고서 새로 고침','프로젝트 마감일은 내일({date} UTC)입니다.','프로젝트 마감일({date} UTC)까지 {days}일 남았습니다.'],
  pt:['Avisos de problemas','Nenhum aviso de problema.','A pessoa responsável não consegue iniciar sessão para tratar deste problema.','Quem comunicou o problema não consegue iniciar sessão para o verificar e fechar.','Sem resolução há {days} dias','É apresentado um aviso após {days} dias sem resolução.','Limite de aviso para problemas por resolver (dias)','Alguns problemas precisam de atenção.','Ver relatório de saúde','Atualizar relatório','O prazo do projeto termina amanhã ({date} UTC).','O prazo do projeto termina em {days} dias ({date} UTC).'],
  ar:['تحذيرات المشكلات','لا توجد تحذيرات بشأن المشكلات.','لا يستطيع المكلّف تسجيل الدخول للعمل على هذه المشكلة.','لا يستطيع المُبلّغ تسجيل الدخول للتحقق من هذه المشكلة وإغلاقها.','بقيت دون حل لمدة {days} يومًا','يظهر تحذير بعد مرور {days} يومًا دون حل.','مدة التحذير للمشكلات دون حل (بالأيام)','تحتاج بعض المشكلات إلى المتابعة.','عرض تقرير سلامة المشروع','تحديث التقرير','الموعد النهائي للمشروع غدًا ({date} UTC).','يتبقى {days} أيام على الموعد النهائي للمشروع ({date} UTC).'],
  hi:['समस्या चेतावनियाँ','कोई समस्या चेतावनी नहीं है।','जिसे यह समस्या सौंपी गई है, वह इस पर काम करने के लिए साइन इन नहीं कर सकता।','रिपोर्टर इस समस्या को सत्यापित और बंद करने के लिए साइन इन नहीं कर सकता।','{days} दिनों से अनसुलझी','{days} दिन तक समस्या अनसुलझी रहने पर चेतावनी दिखाई जाती है।','अनसुलझी समस्या की चेतावनी सीमा (दिन)','कुछ समस्याओं पर ध्यान देने की आवश्यकता है।','स्थिति रिपोर्ट देखें','रिपोर्ट रीफ़्रेश करें','प्रोजेक्ट की समय सीमा कल ({date} UTC) है।','प्रोजेक्ट की समय सीमा {days} दिनों में है ({date} UTC)।'],
};
for(const [code,values] of Object.entries(healthTranslations)){
  Object.assign(dictionaries[code],Object.fromEntries(healthKeys.map((key,index)=>[key,values[index]])));
}

const fixSummaryKeys=['Daily fix email to reporters (UTC)','Off','Send each reporter the previous day’s fix count only when at least one of their issues was fixed.','Fixes to your reports','Review the fixes in My reports and close the issues when ready.','1 issue fixed on {day} (UTC)','{count} issues fixed on {day} (UTC)'];
const fixSummaryTranslations={
  'zh-CN':['报告人每日修复邮件（UTC）','关闭','仅当报告人提交的问题在前一天有修复时，才发送修复数量。','你报告的问题已修复','请在“我的报告”中验证修复，然后关闭相应问题。','{day}（UTC）修复了 1 个问题','{day}（UTC）修复了 {count} 个问题'],
  'zh-TW':['回報者每日修復郵件（UTC）','關閉','僅在回報者提交的問題於前一天有修復時，才寄送修復數量。','你回報的問題已修復','請在「我的回報」中驗證修復，再關閉相應問題。','{day}（UTC）修復了 1 個問題','{day}（UTC）修復了 {count} 個問題'],
  de:['Tägliche E-Mail zu behobenen Issues (UTC)','Aus','Eine E-Mail wird nur versandt, wenn am Vortag mindestens ein selbst gemeldetes Issue behoben wurde.','Behobene eigene Issues','Prüfe die Korrekturen unter „Meine Meldungen“ und schließe die Issues anschließend.','1 Issue am {day} behoben (UTC)','{count} Issues am {day} behoben (UTC)'],
  fr:['Courriel quotidien sur les corrections (UTC)','Désactivé','Chaque auteur reçoit le nombre de ses tickets corrigés la veille si ce nombre est positif.','Corrections de vos signalements','Vérifiez les corrections dans vos signalements, puis fermez les tickets.','1 ticket corrigé le {day} (UTC)','{count} tickets corrigés le {day} (UTC)'],
  es:['Correo diario de incidencias corregidas (UTC)','Desactivado','Cada persona recibe el total de incidencias propias corregidas el día anterior si hubo alguna.','Correcciones de tus incidencias','Revisa las correcciones en Mis informes y cierra las incidencias cuando corresponda.','1 incidencia corregida el {day} (UTC)','{count} incidencias corregidas el {day} (UTC)'],
  ms:['E-mel pembetulan harian kepada pelapor (UTC)','Dimatikan','Hantar bilangan isu yang dibaiki semalam kepada pelapor hanya jika sekurang-kurangnya satu isu mereka dibaiki.','Pembetulan isu yang anda laporkan','Semak pembetulan dalam Laporan saya dan tutup isu apabila sedia.','1 isu dibaiki pada {day} (UTC)','{count} isu dibaiki pada {day} (UTC)'],
  ja:['報告者への修正通知メールの配信時刻（UTC）','オフ','前日に報告者の課題が1件以上修正された場合、その件数をメールで知らせます。','報告した課題の修正','自分の報告で修正内容を確認し、確認できた課題をクローズしてください。','{day}（UTC）に1件修正','{day}（UTC）に{count}件修正'],
  ko:['보고자에게 보내는 일일 수정 이메일(UTC)','끄기','전날 자신이 보고한 이슈가 하나 이상 수정된 경우에만 수정 건수를 이메일로 보냅니다.','보고한 이슈의 수정 내역','내 보고서에서 수정 사항을 확인하고 이슈를 닫으세요.','{day}(UTC)에 이슈 1건 수정','{day}(UTC)에 이슈 {count}건 수정'],
  pt:['Email diário de correções aos autores (UTC)','Desativado','Cada autor recebe a contagem do dia anterior apenas se pelo menos um dos seus problemas tiver sido corrigido.','Correções dos seus problemas','Verifique as correções nos seus relatórios e feche os problemas quando estiverem resolvidos.','1 problema corrigido em {day} (UTC)','{count} problemas corrigidos em {day} (UTC)'],
  ar:['بريد يومي للمبلّغين عن الإصلاحات (UTC)','متوقف','يتلقى كل مبلّغ عدد مشكلاته التي أُصلحت في اليوم السابق إذا أُصلحت واحدة منها على الأقل.','إصلاحات المشكلات التي أبلغت عنها','راجع الإصلاحات في تقاريري وأغلق المشكلات بعد التحقق منها.','أُصلحت مشكلة واحدة بتاريخ {day} (UTC)','عدد المشكلات التي أُصلحت بتاريخ {day} (UTC): {count}'],
  hi:['रिपोर्टर को दैनिक सुधार ईमेल (UTC)','बंद','रिपोर्टर को पिछले दिन के सुधारों की संख्या तभी भेजें जब उसकी कम से कम एक समस्या ठीक हुई हो।','आपकी रिपोर्ट की गई समस्याओं के सुधार','मेरी रिपोर्ट में सुधारों की पुष्टि करें और समस्याएँ बंद करें।','{day} (UTC) को 1 समस्या ठीक हुई','{day} (UTC) को {count} समस्याएँ ठीक हुईं'],
};
for(const [code,values] of Object.entries(fixSummaryTranslations)){
  Object.assign(dictionaries[code],Object.fromEntries(fixSummaryKeys.map((key,index)=>[key,values[index]])));
}

const feedbackKeys=['Improve Issue-tracker','Submit a feature request or bug report to the Issue tracker workspace.','Feedback type','Feature request','Bug report','Submit','Thank you for improving the Issue-tracker.','Choose a feedback type.'];
const feedbackTranslations={
  'zh-CN':['改进问题跟踪器','向 Issue tracker 工作区提交功能建议或错误报告。','反馈类型','功能建议','错误报告','提交','感谢您帮助改进问题跟踪器。','请选择反馈类型。'],
  'zh-TW':['改善問題追蹤器','向 Issue tracker 工作區提交功能建議或錯誤回報。','回饋類型','功能建議','錯誤回報','送出','感謝您協助改善問題追蹤器。','請選擇回饋類型。'],
  de:['Issue-Tracker verbessern','Senden Sie einen Funktionswunsch oder Fehlerbericht an den Issue tracker-Arbeitsbereich.','Art der Rückmeldung','Funktionswunsch','Fehlerbericht','Absenden','Vielen Dank für Ihren Beitrag zur Verbesserung des Issue-Trackers.','Wählen Sie die Art der Rückmeldung.'],
  fr:['Améliorer le suivi des problèmes','Envoyez une demande de fonctionnalité ou un rapport de bogue à l’espace Issue tracker.','Type de retour','Demande de fonctionnalité','Rapport de bogue','Envoyer','Merci de contribuer à améliorer le suivi des problèmes.','Choisissez un type de retour.'],
  es:['Mejorar el seguimiento de incidencias','Envía una solicitud de función o un informe de error al espacio de trabajo Issue tracker.','Tipo de comentario','Solicitud de función','Informe de error','Enviar','Gracias por ayudar a mejorar el seguimiento de incidencias.','Elige un tipo de comentario.'],
  ms:['Tambah baik penjejak isu','Hantar permintaan ciri atau laporan pepijat ke ruang kerja Issue tracker.','Jenis maklum balas','Permintaan ciri','Laporan pepijat','Hantar','Terima kasih kerana membantu menambah baik penjejak isu.','Pilih jenis maklum balas.'],
  ja:['課題トラッカーを改善','Issue tracker ワークスペースに機能要望や不具合報告を送信します。','フィードバックの種類','機能要望','不具合報告','送信','課題トラッカーの改善にご協力いただきありがとうございます。','フィードバックの種類を選択してください。'],
  ko:['이슈 트래커 개선','Issue tracker 작업 공간에 기능 요청이나 버그 보고서를 제출하세요.','피드백 유형','기능 요청','버그 보고','제출','이슈 트래커 개선에 참여해 주셔서 감사합니다.','피드백 유형을 선택하세요.'],
  pt:['Melhorar o rastreador de problemas','Envie uma sugestão de funcionalidade ou um relato de erro para o espaço de trabalho Issue tracker.','Tipo de feedback','Sugestão de funcionalidade','Relato de erro','Enviar','Agradecemos sua contribuição para melhorar o rastreador de problemas.','Escolha um tipo de feedback.'],
  ar:['تحسين متتبع المشكلات','أرسل طلب ميزة أو بلاغًا عن خطأ إلى مساحة عمل Issue tracker.','نوع الملاحظات','طلب ميزة','بلاغ عن خطأ','إرسال','شكرًا لمساهمتك في تحسين متتبع المشكلات.','اختر نوع الملاحظات.'],
  hi:['समस्या ट्रैकर को बेहतर बनाएँ','Issue tracker कार्यस्थान में किसी सुविधा का अनुरोध या बग रिपोर्ट भेजें।','प्रतिक्रिया का प्रकार','सुविधा का अनुरोध','बग रिपोर्ट','भेजें','समस्या ट्रैकर को बेहतर बनाने में मदद करने के लिए धन्यवाद।','प्रतिक्रिया का प्रकार चुनें।'],
};
for(const [code,values] of Object.entries(feedbackTranslations)){
  Object.assign(dictionaries[code],Object.fromEntries(feedbackKeys.map((key,index)=>[key,values[index]])));
}

const followUpKeys=[
  'Email verified. Sign in with the password you received.',
  'Password setup is temporarily unavailable. Reload this link and try again shortly.',
  'Reporter invitations are temporarily unavailable. Reload and try again shortly.',
  'Turning on two-step verification signs this account out everywhere, including here, and revokes its API access tokens.',
  'Removing the authenticator signs this account out everywhere, including here, and revokes its API access tokens.',
  'An administrator with two-step verification also sends factor with a current authenticator or recovery code.',
  'Too many authenticator attempts. Try again later.',
  'Search for a shorter phrase.', 'Too many searches. Try again in a few minutes.', 'Search text is too long.',
  'This project already has 10 workspace codes. Choose one of its earlier codes, or ask the site owner to release one.',
  'This address has received several invitations today. Try again tomorrow.',
  'This project has reached today’s invitation limit. Try again tomorrow, or turn off email verification to add reporters without an email.',
  'This project has used today’s AI allowance. Try again tomorrow.',
  'AI features have reached today’s limit for this site. Try again tomorrow.',
];
const followUpTranslations={
  'zh-CN':['邮箱已验证。请使用收到的密码登录。','暂时无法设置密码。请重新加载此链接，稍后再试。','暂时无法邀请报告人。请重新加载页面，稍后再试。',
    '启用两步验证后，此账户将在所有设备（包括此处）退出登录，其 API 访问令牌也会被撤销。','移除身份验证器后，此账户将在所有设备（包括此处）退出登录，其 API 访问令牌也会被撤销。',
    '启用了两步验证的管理员还需发送 factor，其值为当前的身份验证器验证码或恢复码。','身份验证尝试次数过多。请稍后重试。',
    '请缩短搜索内容。','搜索次数过多。请几分钟后重试。','搜索内容过长。',
    '此项目已有 10 个工作区代码。请选择以前用过的代码，或请站点所有者释放一个。','该地址今天已收到多次邀请。请明天再试。','此项目已达到今日邀请上限。请明天再试，或关闭邮箱验证以在不发送邮件的情况下添加报告人。','此项目今日的 AI 额度已用完。请明天再试。','本站今日的 AI 功能已达上限。请明天再试。'],
  'zh-TW':['信箱已驗證。請使用收到的密碼登入。','暫時無法設定密碼。請重新載入此連結，稍後再試。','暫時無法邀請回報者。請重新載入頁面，稍後再試。',
    '啟用兩步驟驗證後，此帳戶將在所有裝置（包括此處）登出，其 API 存取權杖也會被撤銷。','移除驗證器後，此帳戶將在所有裝置（包括此處）登出，其 API 存取權杖也會被撤銷。',
    '已啟用兩步驟驗證的管理員還需傳送 factor，其值為目前的驗證器代碼或復原碼。','驗證嘗試次數過多。請稍後再試。',
    '請縮短搜尋內容。','搜尋次數過多。請幾分鐘後再試。','搜尋內容過長。',
    '此專案已有 10 個工作區代碼。請選擇先前用過的代碼，或請網站擁有者釋出一個。','此地址今天已收到多次邀請。請明天再試。','此專案已達今日邀請上限。請明天再試，或關閉電子郵件驗證以在不寄送郵件的情況下新增回報者。','此專案今日的 AI 額度已用完。請明天再試。','本網站今日的 AI 功能已達上限。請明天再試。'],
  de:['E-Mail-Adresse bestätigt. Melde dich mit dem Passwort an, das du erhalten hast.','Das Passwort kann gerade nicht festgelegt werden. Lade diesen Link neu und versuche es gleich noch einmal.',
    'Einladungen für Meldende sind gerade nicht verfügbar. Lade die Seite neu und versuche es gleich noch einmal.',
    'Wenn du die Bestätigung in zwei Schritten aktivierst, wird dieses Konto überall abgemeldet, auch hier, und seine API-Zugriffstokens werden widerrufen.',
    'Wenn du den Authenticator entfernst, wird dieses Konto überall abgemeldet, auch hier, und seine API-Zugriffstokens werden widerrufen.',
    'Administratoren mit Bestätigung in zwei Schritten senden zusätzlich factor mit einem aktuellen Authenticator- oder Wiederherstellungscode.',
    'Zu viele Authenticator-Versuche. Versuche es später erneut.',
    'Suche nach einer kürzeren Wortfolge.','Zu viele Suchanfragen. Versuche es in ein paar Minuten erneut.','Der Suchtext ist zu lang.',
    'Dieses Projekt hat bereits 10 Arbeitsbereichscodes. Wähle einen früheren Code oder bitte den Websitebetreiber, einen freizugeben.','Diese Adresse hat heute bereits mehrere Einladungen erhalten. Versuche es morgen erneut.','Dieses Projekt hat das heutige Einladungslimit erreicht. Versuche es morgen erneut oder schalte die E-Mail-Bestätigung aus, um Meldende ohne E-Mail hinzuzufügen.','Dieses Projekt hat sein heutiges KI-Kontingent aufgebraucht. Versuche es morgen erneut.','Die KI-Funktionen dieser Website haben das heutige Limit erreicht. Versuche es morgen erneut.'],
  fr:['Adresse vérifiée. Connectez-vous avec le mot de passe que vous avez reçu.','La définition du mot de passe est momentanément indisponible. Rechargez ce lien et réessayez dans quelques instants.',
    'Les invitations de rapporteurs sont momentanément indisponibles. Rechargez la page et réessayez dans quelques instants.',
    'Activer la validation en deux étapes déconnecte ce compte partout, y compris ici, et révoque ses jetons d’accès API.',
    'Retirer l’application d’authentification déconnecte ce compte partout, y compris ici, et révoque ses jetons d’accès API.',
    'Un administrateur qui utilise la validation en deux étapes envoie aussi factor avec un code d’authentification actuel ou un code de récupération.',
    'Trop de tentatives d’authentification. Réessayez plus tard.',
    'Recherchez une expression plus courte.','Trop de recherches. Réessayez dans quelques minutes.','Le texte recherché est trop long.',
    'Ce projet a déjà 10 codes d’espace de travail. Choisissez l’un de ses anciens codes ou demandez au propriétaire du site d’en libérer un.','Cette adresse a déjà reçu plusieurs invitations aujourd’hui. Réessayez demain.','Ce projet a atteint la limite d’invitations du jour. Réessayez demain ou désactivez la vérification de l’adresse pour ajouter des rapporteurs sans e-mail.','Ce projet a utilisé son quota d’IA du jour. Réessayez demain.','Les fonctionnalités d’IA de ce site ont atteint la limite du jour. Réessayez demain.'],
  es:['Correo verificado. Inicia sesión con la contraseña que recibiste.','No se puede configurar la contraseña en este momento. Vuelve a cargar este enlace e inténtalo de nuevo en unos instantes.',
    'Las invitaciones de informantes no están disponibles en este momento. Vuelve a cargar la página e inténtalo de nuevo en unos instantes.',
    'Al activar la verificación en dos pasos, se cerrará la sesión de esta cuenta en todas partes, también aquí, y se revocarán sus tokens de acceso a la API.',
    'Al quitar el autenticador, se cerrará la sesión de esta cuenta en todas partes, también aquí, y se revocarán sus tokens de acceso a la API.',
    'Un administrador con verificación en dos pasos también envía factor con un código actual del autenticador o un código de recuperación.',
    'Demasiados intentos con el autenticador. Inténtalo de nuevo más tarde.',
    'Busca una frase más corta.','Demasiadas búsquedas. Inténtalo de nuevo en unos minutos.','El texto de búsqueda es demasiado largo.',
    'Este proyecto ya tiene 10 códigos de espacio de trabajo. Elige uno de sus códigos anteriores o pide al propietario del sitio que libere uno.','Esta dirección ya ha recibido varias invitaciones hoy. Inténtalo de nuevo mañana.','Este proyecto ha alcanzado el límite de invitaciones de hoy. Inténtalo de nuevo mañana o desactiva la verificación del correo para añadir informantes sin enviar correo.','Este proyecto ha agotado su cupo de IA de hoy. Inténtalo de nuevo mañana.','Las funciones de IA de este sitio han alcanzado el límite de hoy. Inténtalo de nuevo mañana.'],
  ms:['E-mel disahkan. Log masuk dengan kata laluan yang anda terima.','Persediaan kata laluan tidak tersedia buat sementara waktu. Muat semula pautan ini dan cuba lagi sebentar lagi.',
    'Jemputan pelapor tidak tersedia buat sementara waktu. Muat semula halaman dan cuba lagi sebentar lagi.',
    'Mendayakan pengesahan dua langkah akan melog keluar akaun ini di semua tempat, termasuk di sini, dan membatalkan token akses API akaun ini.',
    'Mengalih keluar aplikasi pengesah akan melog keluar akaun ini di semua tempat, termasuk di sini, dan membatalkan token akses API akaun ini.',
    'Pentadbir yang menggunakan pengesahan dua langkah juga menghantar factor dengan kod pengesah semasa atau kod pemulihan.',
    'Terlalu banyak percubaan pengesahan. Cuba lagi kemudian.',
    'Cari frasa yang lebih pendek.','Terlalu banyak carian. Cuba lagi dalam beberapa minit.','Teks carian terlalu panjang.',
    'Projek ini sudah mempunyai 10 kod ruang kerja. Pilih salah satu kod terdahulunya atau minta pemilik laman melepaskan satu kod.','Alamat ini telah menerima beberapa jemputan hari ini. Cuba lagi esok.','Projek ini telah mencapai had jemputan hari ini. Cuba lagi esok atau matikan pengesahan e-mel untuk menambah pelapor tanpa e-mel.','Projek ini telah menggunakan peruntukan AI hari ini. Cuba lagi esok.','Ciri AI laman ini telah mencapai had hari ini. Cuba lagi esok.'],
  ja:['メールアドレスを確認しました。受け取ったパスワードでサインインしてください。','パスワードを一時的に設定できません。このリンクを再読み込みして、しばらくしてからもう一度お試しください。',
    '報告者の招待は一時的に利用できません。ページを再読み込みして、しばらくしてからもう一度お試しください。',
    '2 段階認証を有効にすると、このアカウントはこの画面を含むすべての場所からサインアウトされ、API アクセストークンも取り消されます。',
    '認証アプリを解除すると、このアカウントはこの画面を含むすべての場所からサインアウトされ、API アクセストークンも取り消されます。',
    '2 段階認証を有効にしている管理者は、現在の認証コードまたはリカバリーコードを factor として送信します。',
    '認証の試行回数が多すぎます。しばらくしてからもう一度お試しください。',
    'もっと短い語句で検索してください。','検索回数が多すぎます。数分後にもう一度お試しください。','検索テキストが長すぎます。',
    'このプロジェクトにはすでに 10 個のワークスペースコードがあります。以前のコードを選ぶか、サイトの所有者に解放を依頼してください。','このアドレスには今日すでに複数の招待が送信されています。明日もう一度お試しください。','このプロジェクトは本日の招待上限に達しました。明日もう一度お試しいただくか、メール確認をオフにしてメールなしで報告者を追加してください。','このプロジェクトは本日の AI 利用枠を使い切りました。明日もう一度お試しください。','このサイトの AI 機能は本日の上限に達しました。明日もう一度お試しください。'],
  ko:['이메일이 인증되었습니다. 받은 비밀번호로 로그인하세요.','지금은 비밀번호를 설정할 수 없습니다. 이 링크를 새로 고친 후 잠시 뒤 다시 시도하세요.',
    '지금은 보고자를 초대할 수 없습니다. 페이지를 새로 고친 후 잠시 뒤 다시 시도하세요.',
    '2단계 인증을 사용하면 이 계정은 이 화면을 포함한 모든 곳에서 로그아웃되고 API 액세스 토큰이 취소됩니다.',
    '인증 앱을 제거하면 이 계정은 이 화면을 포함한 모든 곳에서 로그아웃되고 API 액세스 토큰이 취소됩니다.',
    '2단계 인증을 사용하는 관리자는 현재 인증 코드 또는 복구 코드를 factor로 함께 보냅니다.',
    '인증 시도 횟수가 너무 많습니다. 나중에 다시 시도하세요.',
    '더 짧은 문구로 검색하세요.','검색 횟수가 너무 많습니다. 몇 분 후 다시 시도하세요.','검색어가 너무 깁니다.',
    '이 프로젝트에는 이미 작업 공간 코드가 10개 있습니다. 이전 코드 중 하나를 선택하거나 사이트 소유자에게 코드 해제를 요청하세요.','이 주소로 오늘 이미 여러 번 초대가 발송되었습니다. 내일 다시 시도하세요.','이 프로젝트는 오늘의 초대 한도에 도달했습니다. 내일 다시 시도하거나 이메일 인증을 끄고 이메일 없이 보고자를 추가하세요.','이 프로젝트는 오늘의 AI 사용 한도를 모두 사용했습니다. 내일 다시 시도하세요.','이 사이트의 AI 기능이 오늘의 한도에 도달했습니다. 내일 다시 시도하세요.'],
  pt:['E-mail verificado. Inicie sessão com a palavra-passe que recebeu.','Não é possível definir a palavra-passe neste momento. Recarregue esta ligação e tente novamente daqui a pouco.',
    'Os convites de relatores estão temporariamente indisponíveis. Recarregue a página e tente novamente daqui a pouco.',
    'Ativar a verificação em duas etapas termina a sessão desta conta em todo o lado, incluindo aqui, e revoga os respetivos tokens de acesso à API.',
    'Remover o autenticador termina a sessão desta conta em todo o lado, incluindo aqui, e revoga os respetivos tokens de acesso à API.',
    'Um administrador com verificação em duas etapas também envia factor com um código atual do autenticador ou um código de recuperação.',
    'Demasiadas tentativas de autenticação. Tente novamente mais tarde.',
    'Pesquise uma expressão mais curta.','Demasiadas pesquisas. Tente novamente dentro de alguns minutos.','O texto de pesquisa é demasiado longo.',
    'Este projeto já tem 10 códigos de espaço de trabalho. Escolha um dos códigos anteriores ou peça ao proprietário do site para libertar um.','Este endereço já recebeu vários convites hoje. Tente novamente amanhã.','Este projeto atingiu o limite de convites de hoje. Tente novamente amanhã ou desative a verificação do e-mail para adicionar relatores sem e-mail.','Este projeto esgotou a quota de IA de hoje. Tente novamente amanhã.','As funcionalidades de IA deste site atingiram o limite de hoje. Tente novamente amanhã.'],
  ar:['تم التحقق من البريد الإلكتروني. سجّل الدخول بكلمة المرور التي تلقيتها.','تعيين كلمة المرور غير متاح مؤقتًا. أعد تحميل هذا الرابط وحاول مجددًا بعد قليل.',
    'دعوات المبلّغين غير متاحة مؤقتًا. أعد تحميل الصفحة وحاول مجددًا بعد قليل.',
    'يؤدي تفعيل التحقق بخطوتين إلى تسجيل خروج هذا الحساب من كل مكان، بما في ذلك هنا، وإلغاء رموز الوصول إلى API الخاصة به.',
    'تؤدي إزالة تطبيق المصادقة إلى تسجيل خروج هذا الحساب من كل مكان، بما في ذلك هنا، وإلغاء رموز الوصول إلى API الخاصة به.',
    'يرسل المسؤول الذي فعّل التحقق بخطوتين أيضًا factor مع رمز المصادقة الحالي أو رمز استرداد.',
    'محاولات مصادقة كثيرة جدًا. حاول مرة أخرى لاحقًا.',
    'ابحث بعبارة أقصر.','عمليات بحث كثيرة جدًا. حاول مرة أخرى بعد بضع دقائق.','نص البحث طويل جدًا.',
    'لدى هذا المشروع 10 رموز لمساحة العمل بالفعل. اختر أحد رموزه السابقة أو اطلب من مالك الموقع تحرير أحدها.','تلقى هذا العنوان عدة دعوات اليوم. حاول مرة أخرى غدًا.','بلغ هذا المشروع حد الدعوات لليوم. حاول مرة أخرى غدًا، أو أوقف التحقق من البريد الإلكتروني لإضافة مبلّغين دون بريد.','استنفد هذا المشروع حصة الذكاء الاصطناعي لليوم. حاول مرة أخرى غدًا.','بلغت ميزات الذكاء الاصطناعي في هذا الموقع حدها لليوم. حاول مرة أخرى غدًا.'],
  hi:['ईमेल सत्यापित हो गया। आपको मिले पासवर्ड से साइन इन करें।','पासवर्ड सेट करना अभी उपलब्ध नहीं है। इस लिंक को फिर से लोड करें और थोड़ी देर बाद फिर कोशिश करें।',
    'रिपोर्टर आमंत्रण अभी उपलब्ध नहीं हैं। पेज फिर से लोड करें और थोड़ी देर बाद फिर कोशिश करें।',
    'दो चरणों में सत्यापन चालू करने पर यह खाता यहाँ सहित हर जगह से साइन आउट हो जाएगा और इसके API एक्सेस टोकन रद्द कर दिए जाएँगे।',
    'ऑथेंटिकेटर हटाने पर यह खाता यहाँ सहित हर जगह से साइन आउट हो जाएगा और इसके API एक्सेस टोकन रद्द कर दिए जाएँगे।',
    'दो चरणों में सत्यापन वाले व्यवस्थापक factor के साथ मौजूदा ऑथेंटिकेटर कोड या रिकवरी कोड भी भेजते हैं।',
    'ऑथेंटिकेशन के बहुत अधिक प्रयास। बाद में फिर कोशिश करें।',
    'छोटे वाक्यांश से खोजें।','बहुत अधिक खोजें। कुछ मिनट बाद फिर कोशिश करें।','खोज टेक्स्ट बहुत लंबा है।',
    'इस प्रोजेक्ट के पास पहले से 10 कार्यस्थान कोड हैं। इसका कोई पुराना कोड चुनें या साइट के स्वामी से कोई कोड मुक्त करने को कहें।','इस पते पर आज कई आमंत्रण भेजे जा चुके हैं। कल फिर कोशिश करें।','इस प्रोजेक्ट की आज की आमंत्रण सीमा पूरी हो गई है। कल फिर कोशिश करें, या बिना ईमेल के रिपोर्टर जोड़ने के लिए ईमेल सत्यापन बंद करें।','इस प्रोजेक्ट का आज का AI कोटा समाप्त हो गया है। कल फिर कोशिश करें।','इस साइट की AI सुविधाएँ आज की सीमा तक पहुँच गई हैं। कल फिर कोशिश करें।'],
};
for(const [code,values] of Object.entries(followUpTranslations)){
  Object.assign(dictionaries[code],Object.fromEntries(followUpKeys.map((key,index)=>[key,values[index]])));
}

const issueNavigationKeys=['Previous','Next','Discard unsaved changes and open another issue?'];
for(const [code,values] of Object.entries({
  'zh-CN':['上一个','下一个','放弃未保存的更改并打开另一个问题吗？'],
  'zh-TW':['上一個','下一個','放棄未儲存的變更並開啟另一個問題嗎？'],
  de:['Zurück','Weiter','Ungespeicherte Änderungen verwerfen und ein anderes Problem öffnen?'],
  fr:['Précédent','Suivant','Ignorer les modifications non enregistrées et ouvrir un autre ticket ?'],
  es:['Anterior','Siguiente','¿Descartar los cambios sin guardar y abrir otra incidencia?'],
  ms:['Sebelumnya','Seterusnya','Buang perubahan yang belum disimpan dan buka isu lain?'],
  ja:['前へ','次へ','保存していない変更を破棄して別の課題を開きますか？'],
  ko:['이전','다음','저장하지 않은 변경 사항을 버리고 다른 이슈를 열까요?'],
  pt:['Anterior','Próximo','Descartar as alterações não guardadas e abrir outro problema?'],
  ar:['السابق','التالي','هل تريد تجاهل التغييرات غير المحفوظة وفتح مشكلة أخرى؟'],
  hi:['पिछला','अगला','सहेजे नहीं गए बदलाव छोड़कर दूसरी समस्या खोलें?'],
})){
  Object.assign(dictionaries[code],Object.fromEntries(issueNavigationKeys.map((key,index)=>[key,values[index]])));
}

const accessRequestKeys=[
  'Request received. Open the verification link we emailed you within 24 hours. Your workspace administrator then reviews your request. If this name or email is already registered here, no new request is created, so ask your administrator.',
  'Email verified. Your workspace administrator must approve access before you can sign in.',
  'Confirm your email address to request access to this project.',
  'This verification link is invalid or expired. Request access again.',
  'This address has received several verification emails today. Try again tomorrow.',
  'This project cannot accept more access requests today. Try again tomorrow.',
  'Workspace sign-up is busy. Try again tomorrow.',
  'Too many sample downloads. Try again in a few minutes.',
  'Use a workspace name without hidden characters.',
  'Use a project name without hidden characters.',
];
for(const [code,values] of Object.entries({
  'zh-CN':['请求已收到。请在 24 小时内打开我们通过电子邮件发送的验证链接，之后工作区管理员会审核你的请求。如果此名称或电子邮件已在这里注册，则不会创建新请求，请联系你的管理员。',
    '电子邮件已验证。工作区管理员批准访问后你才能登录。','确认你的电子邮件地址以申请访问此项目。',
    '此验证链接无效或已过期。请重新申请访问。','此地址今天已收到多封验证邮件。请明天再试。',
    '此项目今天无法再接受访问请求。请明天再试。','工作区注册目前繁忙。请明天再试。',
    '示例下载次数过多。请几分钟后再试。','请使用不含隐藏字符的工作区名称。','请使用不含隐藏字符的项目名称。'],
  'zh-TW':['請求已收到。請在 24 小時內開啟我們透過電子郵件寄送的驗證連結，之後工作區管理員會審核你的請求。如果此名稱或電子郵件已在這裡註冊，則不會建立新請求，請聯絡你的管理員。',
    '電子郵件已驗證。工作區管理員核准存取後你才能登入。','確認你的電子郵件地址以申請存取此專案。',
    '此驗證連結無效或已過期。請重新申請存取。','此地址今天已收到多封驗證郵件。請明天再試。',
    '此專案今天無法再接受存取請求。請明天再試。','工作區註冊目前繁忙。請明天再試。',
    '範例下載次數過多。請幾分鐘後再試。','請使用不含隱藏字元的工作區名稱。','請使用不含隱藏字元的專案名稱。'],
  de:['Anfrage erhalten. Öffne innerhalb von 24 Stunden den Bestätigungslink, den wir dir per E-Mail gesendet haben. Danach prüft dein Workspace-Administrator deine Anfrage. Wenn dieser Name oder diese E-Mail hier bereits registriert ist, wird keine neue Anfrage erstellt. Wende dich dann an deinen Administrator.',
    'E-Mail bestätigt. Dein Workspace-Administrator muss den Zugriff genehmigen, bevor du dich anmelden kannst.','Bestätige deine E-Mail-Adresse, um Zugriff auf dieses Projekt anzufragen.',
    'Dieser Bestätigungslink ist ungültig oder abgelaufen. Frage den Zugriff erneut an.','Diese Adresse hat heute bereits mehrere Bestätigungs-E-Mails erhalten. Versuche es morgen erneut.',
    'Dieses Projekt kann heute keine weiteren Zugriffsanfragen annehmen. Versuche es morgen erneut.','Die Workspace-Registrierung ist ausgelastet. Versuche es morgen erneut.',
    'Zu viele Beispiel-Downloads. Versuche es in einigen Minuten erneut.','Verwende einen Workspace-Namen ohne versteckte Zeichen.','Verwende einen Projektnamen ohne versteckte Zeichen.'],
  fr:['Demande reçue. Ouvrez dans les 24 heures le lien de vérification que nous vous avons envoyé par e-mail. L’administrateur de votre espace de travail examinera ensuite votre demande. Si ce nom ou cet e-mail est déjà enregistré ici, aucune nouvelle demande n’est créée ; contactez alors votre administrateur.',
    'E-mail vérifié. L’administrateur de votre espace de travail doit approuver l’accès avant que vous puissiez vous connecter.','Confirmez votre adresse e-mail pour demander l’accès à ce projet.',
    'Ce lien de vérification est invalide ou a expiré. Demandez l’accès à nouveau.','Cette adresse a déjà reçu plusieurs e-mails de vérification aujourd’hui. Réessayez demain.',
    'Ce projet ne peut plus accepter de demandes d’accès aujourd’hui. Réessayez demain.','L’inscription aux espaces de travail est saturée. Réessayez demain.',
    'Trop de téléchargements d’exemple. Réessayez dans quelques minutes.','Utilisez un nom d’espace de travail sans caractères masqués.','Utilisez un nom de projet sans caractères masqués.'],
  es:['Solicitud recibida. Abre en un plazo de 24 horas el enlace de verificación que te enviamos por correo. Después, el administrador de tu espacio de trabajo revisará tu solicitud. Si este nombre o correo ya está registrado aquí, no se crea una nueva solicitud, así que consulta a tu administrador.',
    'Correo verificado. El administrador de tu espacio de trabajo debe aprobar el acceso antes de que puedas iniciar sesión.','Confirma tu dirección de correo para solicitar acceso a este proyecto.',
    'Este enlace de verificación no es válido o ha caducado. Solicita acceso de nuevo.','Esta dirección ya ha recibido varios correos de verificación hoy. Inténtalo de nuevo mañana.',
    'Este proyecto no puede aceptar más solicitudes de acceso hoy. Inténtalo de nuevo mañana.','El registro de espacios de trabajo está saturado. Inténtalo de nuevo mañana.',
    'Demasiadas descargas de ejemplo. Inténtalo de nuevo en unos minutos.','Usa un nombre de espacio de trabajo sin caracteres ocultos.','Usa un nombre de proyecto sin caracteres ocultos.'],
  ms:['Permintaan diterima. Buka pautan pengesahan yang kami e-mel kepada anda dalam masa 24 jam. Pentadbir ruang kerja anda kemudian akan menyemak permintaan anda. Jika nama atau e-mel ini sudah didaftarkan di sini, tiada permintaan baharu dibuat, jadi hubungi pentadbir anda.',
    'E-mel disahkan. Pentadbir ruang kerja anda mesti meluluskan akses sebelum anda boleh log masuk.','Sahkan alamat e-mel anda untuk meminta akses ke projek ini.',
    'Pautan pengesahan ini tidak sah atau telah tamat tempoh. Minta akses sekali lagi.','Alamat ini telah menerima beberapa e-mel pengesahan hari ini. Cuba lagi esok.',
    'Projek ini tidak dapat menerima lebih banyak permintaan akses hari ini. Cuba lagi esok.','Pendaftaran ruang kerja sedang sibuk. Cuba lagi esok.',
    'Terlalu banyak muat turun sampel. Cuba lagi dalam beberapa minit.','Gunakan nama ruang kerja tanpa aksara tersembunyi.','Gunakan nama projek tanpa aksara tersembunyi.'],
  ja:['リクエストを受け付けました。24 時間以内に、メールでお送りした確認リンクを開いてください。その後、ワークスペースの管理者がリクエストを確認します。この名前またはメールアドレスがすでに登録されている場合、新しいリクエストは作成されないため、管理者に問い合わせてください。',
    'メールアドレスを確認しました。サインインするには、ワークスペースの管理者がアクセスを承認する必要があります。','このプロジェクトへのアクセスを申請するには、メールアドレスを確認してください。',
    'この確認リンクは無効か期限切れです。もう一度アクセスを申請してください。','このアドレスには今日すでに複数の確認メールが送信されています。明日もう一度お試しください。',
    'このプロジェクトは今日これ以上アクセスリクエストを受け付けられません。明日もう一度お試しください。','ワークスペースの登録が混み合っています。明日もう一度お試しください。',
    'サンプルのダウンロードが多すぎます。数分後にもう一度お試しください。','非表示の文字を含まないワークスペース名を使用してください。','非表示の文字を含まないプロジェクト名を使用してください。'],
  ko:['요청을 받았습니다. 이메일로 보낸 인증 링크를 24시간 이내에 여세요. 그런 다음 워크스페이스 관리자가 요청을 검토합니다. 이 이름이나 이메일이 이미 여기에 등록되어 있으면 새 요청이 생성되지 않으므로 관리자에게 문의하세요.',
    '이메일이 인증되었습니다. 로그인하려면 워크스페이스 관리자가 액세스를 승인해야 합니다.','이 프로젝트에 대한 액세스를 요청하려면 이메일 주소를 확인하세요.',
    '이 인증 링크가 잘못되었거나 만료되었습니다. 액세스를 다시 요청하세요.','이 주소는 오늘 이미 여러 인증 이메일을 받았습니다. 내일 다시 시도하세요.',
    '이 프로젝트는 오늘 더 이상 액세스 요청을 받을 수 없습니다. 내일 다시 시도하세요.','워크스페이스 가입이 혼잡합니다. 내일 다시 시도하세요.',
    '샘플 다운로드가 너무 많습니다. 몇 분 후에 다시 시도하세요.','숨겨진 문자가 없는 워크스페이스 이름을 사용하세요.','숨겨진 문자가 없는 프로젝트 이름을 사용하세요.'],
  pt:['Pedido recebido. Abra, no prazo de 24 horas, o link de verificação que lhe enviámos por e-mail. Depois, o administrador do seu espaço de trabalho analisa o pedido. Se este nome ou e-mail já estiver registado aqui, não é criado um novo pedido; fale com o seu administrador.',
    'E-mail verificado. O administrador do seu espaço de trabalho tem de aprovar o acesso antes de poder iniciar sessão.','Confirme o seu endereço de e-mail para pedir acesso a este projeto.',
    'Este link de verificação é inválido ou expirou. Peça acesso novamente.','Este endereço já recebeu vários e-mails de verificação hoje. Tente novamente amanhã.',
    'Este projeto não pode aceitar mais pedidos de acesso hoje. Tente novamente amanhã.','O registo de espaços de trabalho está sobrecarregado. Tente novamente amanhã.',
    'Demasiadas transferências de exemplo. Tente novamente dentro de alguns minutos.','Use um nome de espaço de trabalho sem caracteres ocultos.','Use um nome de projeto sem caracteres ocultos.'],
  ar:['تم استلام الطلب. افتح رابط التحقق الذي أرسلناه إليك عبر البريد الإلكتروني خلال 24 ساعة. بعد ذلك يراجع مسؤول مساحة العمل طلبك. إذا كان هذا الاسم أو البريد الإلكتروني مسجلًا هنا بالفعل، فلن يتم إنشاء طلب جديد، لذا تواصل مع المسؤول.',
    'تم التحقق من البريد الإلكتروني. يجب أن يوافق مسؤول مساحة العمل على الوصول قبل أن تتمكن من تسجيل الدخول.','أكّد عنوان بريدك الإلكتروني لطلب الوصول إلى هذا المشروع.',
    'رابط التحقق هذا غير صالح أو منتهي الصلاحية. اطلب الوصول مرة أخرى.','تلقى هذا العنوان عدة رسائل تحقق اليوم. حاول مرة أخرى غدًا.',
    'لا يمكن لهذا المشروع قبول مزيد من طلبات الوصول اليوم. حاول مرة أخرى غدًا.','التسجيل في مساحات العمل مزدحم. حاول مرة أخرى غدًا.',
    'عدد كبير جدًا من تنزيلات النموذج. حاول مرة أخرى بعد بضع دقائق.','استخدم اسم مساحة عمل بدون أحرف مخفية.','استخدم اسم مشروع بدون أحرف مخفية.'],
  hi:['अनुरोध मिल गया। हमारे भेजे गए ईमेल में दिए सत्यापन लिंक को 24 घंटे के भीतर खोलें। इसके बाद आपके कार्यस्थान के व्यवस्थापक आपके अनुरोध की समीक्षा करेंगे। अगर यह नाम या ईमेल यहाँ पहले से पंजीकृत है, तो नया अनुरोध नहीं बनाया जाता, इसलिए अपने व्यवस्थापक से संपर्क करें।',
    'ईमेल सत्यापित हो गया। साइन इन करने से पहले आपके कार्यस्थान के व्यवस्थापक को एक्सेस स्वीकृत करना होगा।','इस प्रोजेक्ट के एक्सेस का अनुरोध करने के लिए अपने ईमेल पते की पुष्टि करें।',
    'यह सत्यापन लिंक अमान्य है या इसकी समय-सीमा समाप्त हो गई है। फिर से एक्सेस का अनुरोध करें।','इस पते पर आज पहले ही कई सत्यापन ईमेल भेजे जा चुके हैं। कल फिर कोशिश करें।',
    'यह प्रोजेक्ट आज और एक्सेस अनुरोध स्वीकार नहीं कर सकता। कल फिर कोशिश करें।','कार्यस्थान पंजीकरण अभी व्यस्त है। कल फिर कोशिश करें।',
    'बहुत अधिक नमूना डाउनलोड। कुछ मिनट बाद फिर कोशिश करें।','छिपे हुए अक्षरों के बिना कार्यस्थान का नाम इस्तेमाल करें।','छिपे हुए अक्षरों के बिना प्रोजेक्ट का नाम इस्तेमाल करें।'],
})){
  Object.assign(dictionaries[code],Object.fromEntries(accessRequestKeys.map((key,index)=>[key,values[index]])));
}

export const requiredTranslationKeys = [...accessRequestKeys,...issueNavigationKeys,...followUpKeys,...fixSummaryKeys,...healthKeys,...feedbackKeys,...dueIssueKeys,...memberAccessKeys,...uploadKeys,...adminLoadKeys,...workspaceLoadKeys,...projectAreaKeys,...assignmentKeys,...projectReviewKeys,...sampleReviewKeys,...projectReportKeys,...issueFlowKeys,...labelAndPlaceholderKeys,...documentationHeadingKeys,...authenticationKeys,...systemWorkspaceKeys,...freeWorkspaceKeys,...passwordRuleKeys,settingsConflict,settingsReload,...authenticatorKeys,...reporterVerificationKeys,...siteManagementKeys,...managementAndStorageKeys,...apiDocumentationKeys,...apiTokenKeys,...sampleIssueKeys,...issueDeletionKeys];

let active = 'en';
const supported = new Set(languages.map(([code])=>code));

export function browserLocale() {
  const browser = globalThis.navigator;
  const requested = browser?.languages?.length ? browser.languages : [browser?.language || 'en'];
  for (const raw of requested) {
    const value=String(raw).replace('_','-'), lower=value.toLowerCase();
    if (lower.startsWith('zh')) {
      if (/-(tw|hk|mo|hant)(?:-|$)/i.test(value)) return 'zh-TW';
      return 'zh-CN';
    }
    const base=lower.split('-')[0];
    if(supported.has(base)) return base;
  }
  return 'en';
}

export function setLocale(preference) {
  active=supported.has(preference)?preference:browserLocale();
  const html=document.documentElement;
  html.lang=active;
  html.dir=active==='ar'?'rtl':'ltr';
  return active;
}

export const locale = () => active;
export const t = (text, language=active) => dictionaries[language]?.[text] || text;
export function tf(text, values={}, language=active) {
  return t(text,language).replace(/\{([a-z]+)\}/gi,(match,key)=>Object.hasOwn(values,key)?String(values[key]):match);
}

export function hasTranslation(code,key) {
  return code==='en'||Boolean(dictionaries[code]?.[key]);
}

const userContent = '.issue-link b,.body-copy,.profile b,.space b,.reporter,.history b,.fix-note,.cleanup-row b,code,pre,[data-no-i18n]';
export function translateTree(container) {
  if(active==='en'||!container) return;
  const visit=node=>{
    if(node.nodeType===3){
      const parent=node.parentElement;
      if(!parent||parent.closest(userContent))return;
      const value=node.nodeValue, trimmed=value.trim(), translated=t(trimmed);
      if(trimmed&&translated!==trimmed)node.nodeValue=value.replace(trimmed,translated);
      return;
    }
    if(node.nodeType!==1)return;
    for(const name of ['aria-label','placeholder','title'])if(node.hasAttribute(name))node.setAttribute(name,t(node.getAttribute(name)));
    for(const child of [...node.childNodes])visit(child);
  };
  visit(container);
}
