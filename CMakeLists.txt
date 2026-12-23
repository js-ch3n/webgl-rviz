cmake_minimum_required(VERSION 3.0.2)
project(webgl_rviz)
find_package(catkin REQUIRED)
catkin_package()

# In a source/devel workspace roslaunch runs the executable in scripts/.
# Keep the bridge and its private Python modules together in install space.
install(PROGRAMS scripts/webgl_rviz_node.py
  DESTINATION ${CATKIN_PACKAGE_BIN_DESTINATION})
install(FILES scripts/webgl_rviz_messages.py scripts/webgl_rviz_browser.py scripts/webgl_rviz_classic.py
  DESTINATION ${CATKIN_PACKAGE_BIN_DESTINATION})
install(DIRECTORY launch web
  DESTINATION ${CATKIN_PACKAGE_SHARE_DESTINATION})
